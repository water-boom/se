import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../ui';
import { apiClient, ApiRequestError } from '../../services/apiClient';
import { kbStore } from '../../services/knowledgeBaseStore';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import type { KnowledgeReviewResponse, RecordKnowledgeReviewInput } from '../../services/knowledgeReview';
import { KnowledgeReviewBadge } from './KnowledgeReviewBadge';
import { describeReviewReason, isDocReviewDue, resolveKnowledgeReviewStatus } from './knowledgeReviewStatus';

interface KnowledgeReviewPanelProps {
  docId: string;
  reviewAt?: string | null;
  isReading: boolean;
  contentChanging: boolean;
  freshnessKey: string;
}

export function KnowledgeReviewPanel({ docId, reviewAt, isReading, contentChanging, freshnessKey }: KnowledgeReviewPanelProps) {
  const labelId = useId();
  const enabled = Boolean(docId && apiClient.getToken() && !kbStore.getIsDemoMode());
  const canRead = enabled && !contentChanging;
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([docId, reviewAt, freshnessKey, attempt, canRead]);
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
  const status = resolveKnowledgeReviewStatus(review, reviewAt);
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

  const members = kbStore.getMembers();
  const maintainerId = review?.maintainerId ?? '';
  const maintainer = members.find((member) => member.userId === maintainerId);
  const requestedMaintainerId = draftMaintainer ?? maintainerId;
  const canAssignMaintainer = response?.canAssignMaintainer === true;
  const canRecordReview = response?.canRecordReview === true;
  const reason = describeReviewReason(review?.reason) ||
    (status === 'NEEDS_REVIEW' && isDocReviewDue(review?.expiresAt) ? '上次核验已过有效期。' : null);
  const formatDate = (value: string) => new Date(value).toLocaleDateString('zh-CN');

  const submit = async (task: () => Promise<KnowledgeReviewResponse>, action: 'maintainer' | 'review') => {
    if (pending) return;
    setFeedback(undefined);
    setPending(true);
    try {
      const result = await task();
      if (activeKey.current === key) {
        if (result?.knowledgeReview) setState({ key, response: result });
        else setAttempt((value) => value + 1);
      }
      if (action === 'maintainer') setDraftMaintainer(undefined);
      else setNote('');
      setFeedback({ error: false, message: action === 'maintainer' ? '维护人设置已保存' : '核验结论已记录' });
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 409 && action === 'review') {
        setFeedback({
          error: true,
          message: '当前正文尚未生成匹配的版本快照。请等待同步，或先在版本历史中保存当前快照，再重新核验。',
        });
        setAttempt((value) => value + 1);
      } else {
        setFeedback({ error: true, message: formatApiErrorMessage(error, '操作未保存，请检查后重试') });
      }
    } finally {
      setPending(false);
    }
  };

  const record = (decision: RecordKnowledgeReviewInput['decision']) =>
    submit(() => apiClient.recordKnowledgeReview(docId, {
      decision,
      ...(response?.reviewableSnapshotId ? { snapshotId: response.reviewableSnapshotId } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    }), 'review');

  return (
    <section aria-labelledby={labelId} className="mt-3 space-y-2 rounded-lg border border-line bg-subtle/40 px-3.5 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <h2 id={labelId} className="font-semibold text-ink">知识核验</h2>
        <KnowledgeReviewBadge status={isReading && !contentChanging ? status : 'UNKNOWN'} />
        {loading && <span role="status" className="text-ink-subtle">正在读取…</span>}
        {isReading && reason && <span className="text-ink-muted">{reason}</span>}
        {contentChanging && <span className="text-ink-muted">当前内容尚未确认保存，暂不能核验。</span>}
        {!isReading && !contentChanging && <span className="text-ink-muted">切回阅读模式可确认当前版本的核验状态。</span>}
      </div>
      {review && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-muted">
          <span>维护人：{maintainer?.username ?? (maintainerId ? '成员名称暂不可用' : '未指派')}</span>
          {isReading && review.reviewedAt && <span>最近核验：<time dateTime={review.reviewedAt}>{formatDate(review.reviewedAt)}</time></span>}
          {isReading && status === 'VERIFIED' && review.expiresAt && (
            <span>有效至：<time dateTime={review.expiresAt}>{formatDate(review.expiresAt)}</time></span>
          )}
        </div>
      )}
      {request?.error && (
        <div className="flex flex-wrap items-center gap-2">
          <span role="alert" className="text-ink-muted">核验状态未读取：{request.error}</span>
          <Button size="sm" variant="outline" onClick={() => setAttempt((value) => value + 1)}>重新读取</Button>
        </div>
      )}
      {feedback && <p role={feedback.error ? 'alert' : 'status'} className="text-ink-muted">{feedback.message}</p>}
      {(canAssignMaintainer || (canRecordReview && isReading)) && (
        <details open={managementOpen} onToggle={(event) => setManagementOpen(event.currentTarget.open)}
          className="space-y-2 border-t border-line pt-2">
          <summary className="cursor-pointer font-medium text-accent">管理维护与核验</summary>
          <fieldset disabled={pending} className="min-w-0 space-y-3">
            {canAssignMaintainer && (
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-0 max-w-full flex-col gap-1 text-ink-muted">
                  指派维护人
                  <select
                    aria-label="指派维护人"
                    className="nt-input h-9 max-w-full rounded px-2 text-xs"
                    value={requestedMaintainerId}
                    onChange={(event) => setDraftMaintainer(event.target.value)}
                  >
                    <option value="">未指派</option>
                    {maintainerId && !maintainer && <option value={maintainerId}>当前维护人（名称暂不可用）</option>}
                    {members.map((member) => <option key={member.userId} value={member.userId}>{member.username}</option>)}
                  </select>
                </label>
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
                  <textarea className="nt-input block w-full rounded p-2 text-xs" rows={2} maxLength={255} value={note}
                    onChange={(event) => setNote(event.target.value)} />
                </label>
                {!response?.reviewableSnapshotId && (
                  <p className="text-ink-muted">若当前正文没有匹配的版本快照，请先在版本历史中保存快照。</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => void record('STILL_VALID')}>确认仍有效（90 天）</Button>
                  <Button size="sm" variant="outline" onClick={() => void record('NEEDS_REVIEW')}>标记待复审</Button>
                </div>
              </div>
            )}
          </fieldset>
        </details>
      )}
    </section>
  );
}
