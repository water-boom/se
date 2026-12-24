import { ChevronRight } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '../ui';
import { apiClient, ApiRequestError } from '../../services/apiClient';
import { kbStore } from '../../services/knowledgeBaseStore';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import type { KnowledgeReviewResponse, RecordKnowledgeReviewInput } from '../../services/knowledgeReview';
import { KnowledgeReviewBadge } from './KnowledgeReviewBadge';
import { describeReviewReason, isDocReviewDue, resolveKnowledgeReviewStatus } from './knowledgeReviewStatus';

interface KnowledgeReviewPanelProps {
  docId: string;
  workspaceId?: string;
  isReading: boolean;
  contentChanging: boolean;
  contentConnecting?: boolean;
  canSaveSnapshot?: boolean;
  isLocked?: boolean;
  canUnlock?: boolean;
  freshnessKey: string;
}

export function KnowledgeReviewPanel({ docId, workspaceId, isReading, contentChanging, contentConnecting = false,
  canSaveSnapshot = false, isLocked = false, canUnlock = false, freshnessKey }: KnowledgeReviewPanelProps) {
  const labelId = useId();
  const maintainerSelectId = useId();
  const enabled = Boolean(docId && apiClient.getToken() && !kbStore.getIsDemoMode());
  const canRead = enabled && !contentChanging && !contentConnecting;
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([docId, workspaceId, freshnessKey, attempt, canRead]);
  const activeKey = useRef(key);
  activeKey.current = key;
  const [state, setState] = useState<{ key: string; response?: KnowledgeReviewResponse; error?: string }>();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean }>();
  const [draftMaintainer, setDraftMaintainer] = useState<string>();
  const [note, setNote] = useState('');
  const [managementOpen, setManagementOpen] = useState(false);
  const request = state?.key === key ? state : undefined;
  const response = canRead ? request?.response : undefined;
  const review = response?.knowledgeReview;
  const status = resolveKnowledgeReviewStatus(review);
  const loading = canRead && !request;

  useEffect(() => {
    if (!canRead) {
      setState(undefined);
      return;
    }
    const controller = new AbortController();
    void apiClient.getKnowledgeReview(docId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (!result?.knowledgeReview) throw new Error('核验响应不完整，请重试');
      setState({ key, response: result });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setState({ key, error: formatApiErrorMessage(error, '无法读取核验状态，请重试') });
      }
    });
    return () => controller.abort();
  }, [docId, canRead, key]);

  if (!enabled) return null;

  const members = workspaceId ? kbStore.getMembers(workspaceId) : [];
  const assignableSet = response?.assignableMaintainerIds
    ? new Set(response.assignableMaintainerIds)
    : null;
  const assignableMembers = assignableSet
    ? members.filter((member) => assignableSet.has(member.userId))
    : members;
  const maintainerId = review?.maintainerId ?? '';
  const maintainer = members.find((member) => member.userId === maintainerId);
  const requestedMaintainerId = draftMaintainer ?? maintainerId;
  const canAssignMaintainer = canRead && response?.canAssignMaintainer === true;
  const canRecordReview = canRead && response?.canRecordReview === true;
  const reason = describeReviewReason(review?.reason) ||
    (status === 'NEEDS_REVIEW' && isDocReviewDue(review?.expiresAt) ? '上次核验已过有效期。' : null);
  const formatDate = (value: string) => new Date(value).toLocaleDateString('zh-CN');

  const submit = async (task: () => Promise<KnowledgeReviewResponse>, action: 'maintainer' | 'review' | 'snapshot') => {
    if (pending || !canRead) return;
    setFeedback(undefined);
    setPending(true);
    try {
      const result = await task();
      if (activeKey.current === key) {
        if (result?.knowledgeReview) setState({ key, response: result });
        else setAttempt((value) => value + 1);
      }
      if (action === 'maintainer') setDraftMaintainer(undefined);
      if (action === 'review') setNote('');
      const message = action === 'maintainer' ? '维护人设置已保存' : action === 'review'
        ? '核验结论已记录'
        : result?.reviewableSnapshotId ? '已保存此版快照。确认内容后即可记录核验。' : '快照已保存，但不再匹配当前正文。请等同步完成后重试。';
      setFeedback({ error: action === 'snapshot' && !result?.reviewableSnapshotId, message });
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 409 && action === 'review') {
        setFeedback({
          error: true,
          message: '当前正文刚发生变化，原快照已不匹配。同步后请保存此版快照，再记录核验。',
        });
        setAttempt((value) => value + 1);
      } else {
        setFeedback({ error: true, message: formatApiErrorMessage(error, '操作未保存，请检查后重试') });
      }
    } finally {
      setPending(false);
    }
  };

  const saveSnapshot = () => submit(async () => {
    await kbStore.createVersion(docId, '知识核验基线');
    return apiClient.getKnowledgeReview(docId);
  }, 'snapshot');

  const record = (decision: RecordKnowledgeReviewInput['decision']) =>
    submit(() => apiClient.recordKnowledgeReview(docId, {
      decision,
      ...(response?.reviewableSnapshotId ? { snapshotId: response.reviewableSnapshotId } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    }), 'review');

  return (
    <section aria-labelledby={labelId} className="noter-review-panel">
      <div className="noter-review-status-row">
        <h2 id={labelId} className="shrink-0 font-semibold text-ink">知识核验</h2>
        {contentConnecting ? (
          <span role="status" className="text-ink-muted">协作未同步，核验状态待确认</span>
        ) : loading ? (
          <span role="status" className="text-ink-muted">正在读取…</span>
        ) : (
          <KnowledgeReviewBadge status={isReading && !contentChanging && !request?.error ? status : 'UNKNOWN'} />
        )}
        {review && maintainerId && (
          <span className="text-ink-muted">{maintainer ? `维护人：${maintainer.username}` : '维护人名称暂不可见'}</span>
        )}
        {review && !maintainerId && canAssignMaintainer && (
          <span className="text-ink-muted">尚未分配维护人</span>
        )}
        {isReading && status === 'VERIFIED' && review?.expiresAt && (
          <span className="text-ink-muted whitespace-nowrap">此版核验有效至 <time dateTime={review.expiresAt}>{formatDate(review.expiresAt)}</time></span>
        )}
        {!isReading && !contentChanging && (
          <span className="text-ink-muted">· 切回阅读模式查看此版核验结果</span>
        )}
      </div>
      {isReading && reason && !contentChanging && !request?.error && <p className="text-ink-muted">{reason}</p>}
      {contentChanging && <p className="text-ink-muted">正文还未确认保存，暂不能核验。</p>}
      {request?.error && (
        <div className="flex flex-wrap items-center gap-2">
          <span role="alert" className="text-status-danger">核验状态未读取：{request.error}</span>
          <Button size="sm" variant="outline" onClick={() => setAttempt((value) => value + 1)}>重新读取</Button>
        </div>
      )}
      {canRead && feedback && (
        <p
          role={feedback.error ? 'alert' : 'status'}
          className={feedback.error ? 'text-status-danger' : 'text-ink-muted'}
        >
          {feedback.message}
        </p>
      )}
      {(canAssignMaintainer || (canRecordReview && isReading)) && (
        <details open={managementOpen} onToggle={(event) => setManagementOpen(event.currentTarget.open)}
          className="noter-review-details">
          <summary><ChevronRight size={13} aria-hidden="true" />管理维护与核验</summary>
          <fieldset disabled={pending} className="min-w-0 space-y-3 border-t border-line pt-2.5">
            {isReading && review?.reviewedAt && (
              <p className="text-ink-muted">最近核验：<time dateTime={review.reviewedAt}>{formatDate(review.reviewedAt)}</time></p>
            )}
            {canAssignMaintainer && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex min-w-0 max-w-full flex-col gap-1 text-ink-muted">
                  <label htmlFor={maintainerSelectId}>指派维护人</label>
                  <Select
                    disabled={pending}
                    value={requestedMaintainerId || '__unassigned__'}
                    onValueChange={(value) =>
                      setDraftMaintainer(value === '__unassigned__' ? '' : value)
                    }
                  >
                    <SelectTrigger
                      id={maintainerSelectId}
                      aria-label="指派维护人"
                      className="h-9 min-w-[160px] max-w-full text-xs"
                    >
                      <SelectValue placeholder="未指派" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__unassigned__">未指派</SelectItem>
                      {maintainerId && !assignableMembers.some((member) => member.userId === maintainerId) && (
                        <SelectItem value={maintainerId}>
                          {maintainer ? `${maintainer.username}（当前无本篇编辑权限）` : '当前维护人（名称暂不可用）'}
                        </SelectItem>
                      )}
                      {assignableMembers.map((member) => (
                        <SelectItem key={member.userId} value={member.userId}>
                          {member.username}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending || requestedMaintainerId === maintainerId}
                  onClick={() => void submit(
                    () => apiClient.assignKnowledgeMaintainer(docId, requestedMaintainerId || null),
                    'maintainer',
                  )}
                >
                  保存维护人
                </Button>
              </div>
            )}
            {canRecordReview && isReading && (
              <div className="space-y-1.5">
                <label className="block space-y-1 text-ink-muted">
                  <span>复审说明（可选）</span>
                  <Textarea
                    uiSize="sm"
                    rows={2}
                    maxLength={255}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                  />
                </label>
                {!response?.reviewableSnapshotId ? (
                  <div className="space-y-2">
                    <p className="text-ink-muted">
                      {isLocked
                        ? canUnlock
                          ? '定稿页还没有匹配的快照。先在标题下解除锁定，然后保存此版快照，再记录核验。'
                          : '定稿页还没有匹配的快照。请有解锁权限的成员解除锁定并保存此版快照。'
                        : canSaveSnapshot
                          ? '当前正文没有可核验的快照。先保存此版，不会自动标记为已核验。'
                          : '暂时无法保存此版快照。请确认协作连接和编辑权限。'}
                    </p>
                    {canSaveSnapshot && !isLocked && (
                      <Button type="button" size="sm" onClick={() => void saveSnapshot()}>保存此版快照</Button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => void record('STILL_VALID')}>确认仍有效（90 天）</Button>
                    <Button size="sm" variant="outline" onClick={() => void record('NEEDS_REVIEW')}>标记待复审</Button>
                  </div>
                )}
              </div>
            )}
          </fieldset>
        </details>
      )}
    </section>
  );
}
