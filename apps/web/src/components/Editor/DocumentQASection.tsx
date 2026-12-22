import React, { useId, useMemo, useState } from 'react';
import {
  Check,
  Lock,
  MapPin,
  MessageSquare,
  MessageSquareText,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  CommentDto,
  DocPermission,
  canResolveComment,
  isAtLeastEdit,
} from '@syncnote/shared';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { cn } from '../../lib/utils';
import { splitQuoteAndBody } from './commentHelpers';
import {
  Avatar,
  Badge,
  Banner,
  Button,
  EmptyState,
  Input,
  SegmentedControl,
  Textarea,
} from '../ui';

export type QAFilterMode = 'all' | 'open' | 'resolved';

export interface DocumentQASectionProps {
  docId: string;
  comments: CommentDto[];
  effectivePermission: DocPermission;
  currentUserId?: string;
  isLocked?: boolean;
  canComment: boolean;
  onCreateComment: (content: string) => Promise<void>;
  onAddReply: (parentId: string, content: string) => Promise<void>;
  onToggleResolve: (commentId: string) => Promise<void>;
  onDeleteComment: (commentId: string, anchorMarkId?: string | null) => Promise<void>;
  onJumpToAnchor?: (anchorMarkId: string) => boolean | void;
  embedded?: boolean;
  canCreate?: boolean;
  loading?: boolean;
  syncError?: boolean;
  pendingQuote?: string;
  onClearPendingQuote?: () => void;
}

function formatQATime(iso?: string | null): string {
  if (!iso) return '刚刚';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '刚刚';
    return d.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '刚刚';
  }
}

export const DocumentQASection: React.FC<DocumentQASectionProps> = ({
  comments,
  effectivePermission,
  currentUserId,
  isLocked = false,
  canComment,
  onCreateComment,
  onAddReply,
  onToggleResolve,
  onDeleteComment,
  onJumpToAnchor,
  embedded = false,
  canCreate = true,
  loading = false,
  syncError = false,
  pendingQuote,
  onClearPendingQuote,
}) => {
  const [filter, setFilter] = useState<QAFilterMode>('all');
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const composerId = useId();
  const replyInputBaseId = useId();

  const counts = useMemo(() => {
    const resolved = comments.filter((c) => Boolean(c.isResolved)).length;
    const open = comments.length - resolved;
    return { all: comments.length, open, resolved };
  }, [comments]);

  const filteredComments = useMemo(() => {
    if (filter === 'open') return comments.filter((c) => !c.isResolved);
    if (filter === 'resolved') return comments.filter((c) => Boolean(c.isResolved));
    return comments;
  }, [comments, filter]);

  const handleCreateSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const content = draft.trim();
    if (!content || !canComment || submitting) return;
    setSubmitting(true);
    try {
      await onCreateComment(content);
      setDraft('');
      if (filter === 'resolved') setFilter('all');
    } catch (err) {
      toast.error(
        `${pendingQuote ? '发表批注失败' : '发表讨论失败'}：${formatApiErrorMessage(err, '请稍后重试')}`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplySubmit = async (e: React.FormEvent, parentId: string) => {
    e.preventDefault();
    const content = replyDraft.trim();
    if (!content || !canComment || busyId) return;
    setBusyId(parentId);
    try {
      await onAddReply(parentId, content);
      setReplyDraft('');
      setReplyingToId(null);
    } catch {
      // toast handled by caller
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveClick = async (commentId: string) => {
    if (busyId) return;
    setBusyId(commentId);
    try {
      await onToggleResolve(commentId);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteClick = async (commentId: string, anchorMarkId?: string | null) => {
    if (busyId) return;
    setBusyId(commentId);
    try {
      await onDeleteComment(commentId, anchorMarkId);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      aria-label={embedded ? '本页批注区' : '文档问答与讨论区'}
      data-testid="document-qa-section"
      className={cn(
        'print:hidden',
        embedded ? 'min-w-0' : 'mt-10 border-t border-line pt-7',
      )}
    >
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-2',
          embedded ? 'mb-3' : 'mb-4 gap-3',
        )}
      >
        {!embedded && (
          <div className="flex items-center gap-2">
            <MessageSquareText size={16} className="text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">文档问答与讨论</h2>
            <Badge variant="subtle" className="font-mono-tabular">
              {counts.all} 条讨论 · {counts.open} 待解决
            </Badge>
          </div>
        )}
        {embedded && (
          <span className="font-mono-tabular text-[11px] text-ink-muted">
            {counts.all} 条批注 · {counts.open} 待处理
          </span>
        )}

        <SegmentedControl<QAFilterMode>
          size="sm"
          ariaLabel="筛选文档问答状态"
          value={filter}
          onValueChange={setFilter}
          options={[
            { value: 'all', label: '全部', badge: counts.all },
            { value: 'open', label: '待解决', badge: counts.open },
            { value: 'resolved', label: '已解决', badge: counts.resolved },
          ]}
        />
      </div>

      {isLocked && canComment && (
        <Banner
          variant="info"
          icon={<Lock size={13} />}
          className="mb-4"
        >
        {embedded
          ? '文稿已定稿锁定，正文禁止写入；您仍可在此回复批注及标注解决状态。'
          : '文稿已定稿锁定，正文禁止写入；您仍可在此发表提问、回复及标注解决状态。'}
        </Banner>
      )}

      {loading && comments.length === 0 ? (
        <p role="status" className="py-8 text-center text-xs text-ink-muted">
          {embedded ? '正在读取本页批注…' : '正在读取本页讨论…'}
        </p>
      ) : syncError && comments.length === 0 ? null : filteredComments.length === 0 ? (
        <div className="mb-5 rounded-lg border border-dashed border-line bg-surface/50">
          <EmptyState
            compact
            icon={<MessageSquare size={16} />}
            title={
              embedded
                ? filter === 'open'
                  ? '暂无待处理批注'
                  : filter === 'resolved'
                    ? '暂无已解决批注'
                    : '还没有页内批注'
                : filter === 'open'
                  ? '暂无待解决讨论'
                  : filter === 'resolved'
                    ? '暂无已解决讨论'
                    : '还没有人发起讨论'
            }
            description={
              embedded
                ? canComment
                  ? '当前还没有页内划词批注。'
                  : '当前访问权限仅支持查阅现有批注。'
                : canComment
                  ? '可在下方提出疑问、补充审阅建议或记录讨论结论。'
                  : '当前访问权限仅支持查阅现有讨论内容。'
            }
          />
        </div>
      ) : (
        <div className="mb-5 space-y-3">
          {filteredComments.map((item) => {
            const isAuthor = Boolean(
              currentUserId && item.authorId && item.authorId === currentUserId,
            );
            const allowResolve = canResolveComment(effectivePermission, isAuthor, false);
            const allowDelete = isAtLeastEdit(effectivePermission) || isAuthor;
            const authorLabel = item.authorName || item.guestName || '访客协作者';
            const { quote, body } = splitQuoteAndBody(item.content);
            const isReplying = replyingToId === item.id;
            const isBusy = busyId === item.id;

            return (
              <article
                key={item.id}
                className="rounded-lg border border-line bg-surface p-3.5 shadow-ambient transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar
                      size="sm"
                      src={item.authorAvatar}
                      name={authorLabel}
                      fallback="访"
                    />
                    <span className="truncate text-xs font-semibold text-ink">
                      {authorLabel}
                    </span>
                    {item.anchorMarkId && (
                      <Badge variant="warning" className="gap-1 px-1.5 py-0 text-[10px]">
                        正文划词批注
                      </Badge>
                    )}
                    {item.isResolved && (
                      <Badge variant="ready" className="gap-1 px-1.5 py-0 text-[10px]">
                        <Check size={10} />
                        已解决
                      </Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {item.anchorMarkId && onJumpToAnchor && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onJumpToAnchor(item.anchorMarkId!)}
                        className="h-6 px-2 text-[11px] text-accent hover:text-accent [@media(pointer:coarse)]:min-h-10"
                        title="定位并高亮正文划词位置"
                      >
                        <MapPin size={11} />
                        <span>定位到正文</span>
                      </Button>
                    )}
                    <span className="font-mono-tabular text-[10.5px] text-ink-subtle">
                      {formatQATime(item.createdAt)}
                    </span>
                  </div>
                </div>

                {quote && (
                  <blockquote className="mt-2.5 border-l-2 border-accent pl-2.5 text-[11.5px] italic text-ink-muted">
                    “{quote}”
                  </blockquote>
                )}

                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-ink">
                  {body}
                </p>

                {item.replies && item.replies.length > 0 && (
                  <div className="mt-3 space-y-2 border-l-2 border-line pl-3">
                    {item.replies.map((reply) => {
                      const replyAuthor = reply.authorName || reply.guestName || '协作者';
                      return (
                        <div
                          key={reply.id}
                          className="rounded-md border border-line/60 bg-subtle/60 px-2.5 py-2 text-[11.5px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <Avatar
                                size="xs"
                                src={reply.authorAvatar}
                                name={replyAuthor}
                                fallback="访"
                              />
                              <span className="truncate font-medium text-ink">{replyAuthor}</span>
                            </div>
                            <span className="font-mono-tabular shrink-0 text-[10px] text-ink-subtle">
                              {formatQATime(reply.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap leading-relaxed text-ink-muted">
                            {reply.content}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {(canComment || allowResolve || allowDelete) && (
                  <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5 border-t border-line pt-2">
                    {canComment && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        aria-expanded={isReplying}
                        onClick={() => {
                          setReplyingToId((prev) => (prev === item.id ? null : item.id));
                          setReplyDraft('');
                        }}
                        className="h-6 px-2 text-[11px] [@media(pointer:coarse)]:min-h-10"
                      >
                        <MessageSquare size={11} />
                        <span>{isReplying ? '收起回复' : '回复'}</span>
                      </Button>
                    )}
                    {allowResolve && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleResolveClick(item.id)}
                        className="h-6 px-2 text-[11px] text-accent hover:text-accent [@media(pointer:coarse)]:min-h-10"
                      >
                        {item.isResolved ? <RotateCcw size={11} /> : <Check size={11} />}
                        <span>{item.isResolved ? '重新打开' : '标记解决'}</span>
                      </Button>
                    )}
                    {allowDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleDeleteClick(item.id, item.anchorMarkId)}
                        aria-label="删除批注"
                        className="h-6 px-2 text-[11px] text-ink-subtle hover:bg-status-danger/10 hover:text-status-danger [@media(pointer:coarse)]:min-h-10"
                      >
                        <Trash2 size={11} />
                        <span>删除</span>
                      </Button>
                    )}
                  </div>
                )}

                {canComment && isReplying && (
                  <form
                    onSubmit={(e) => void handleReplySubmit(e, item.id)}
                    className="mt-2.5 flex items-center gap-2 border-t border-line pt-2.5"
                  >
                    <label htmlFor={`${replyInputBaseId}-${item.id}`} className="sr-only">
                      {embedded ? '回复批注' : '回复讨论'}
                    </label>
                    <Input
                      id={`${replyInputBaseId}-${item.id}`}
                      uiSize="sm"
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      }}
                      placeholder="输入回复内容…"
                      className="flex-1"
                    />
                    <Button
                      type="submit"
                      variant="accent"
                      size="sm"
                      disabled={!replyDraft.trim() || isBusy}
                      className="[@media(pointer:coarse)]:min-h-10"
                    >
                      <Send size={11} />
                      <span>发送</span>
                    </Button>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}

      {embedded && canComment && !pendingQuote && (
        <p className="rounded-lg border border-dashed border-line bg-surface/60 px-3 py-2.5 text-[11px] leading-relaxed text-ink-subtle">
          在正文划选文字并点击「批注」，即可添加锚点批注。
        </p>
      )}

      {embedded && canComment && pendingQuote && !canCreate && (
        <p role="status" className="rounded-lg border border-dashed border-line bg-surface/60 px-3 py-2.5 text-[11px] leading-relaxed text-ink-subtle">
          当前文档不可编辑或已定稿锁定，无法添加锚点批注。
        </p>
      )}

      {canComment && (!embedded || (pendingQuote && canCreate)) && (
        <form
          onSubmit={handleCreateSubmit}
          className={cn(
            'space-y-2.5 rounded-lg border border-line bg-surface',
            embedded ? 'p-2.5' : 'p-3.5 shadow-ambient',
          )}
        >
          {pendingQuote && (
            <div className="flex items-start justify-between gap-2 border-l-2 border-accent pl-2.5 font-serif-editorial text-[11.5px] italic text-ink-muted">
              <span className="line-clamp-2">“{pendingQuote}”</span>
              {onClearPendingQuote && (
                <button
                  type="button"
                  onClick={onClearPendingQuote}
                  className="shrink-0 text-ink-subtle hover:text-ink"
                  title="取消引用"
                  aria-label="取消引用"
                >
                  <X size={11} />
                </button>
              )}
            </div>
          )}
          <label htmlFor={composerId} className="block text-xs font-medium text-ink">
            {embedded ? '添加批注' : '发起文末提问或讨论'}
          </label>
          <Textarea
            id={composerId}
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                (e.ctrlKey || e.metaKey) &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault();
                void handleCreateSubmit();
              }
            }}
            placeholder={
              embedded
                ? '填写批注内容…'
                : '对文档内容有疑问、补充建议或待办结论？在此写下讨论（Ctrl+Enter 发送）…'
            }
            className="resize-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-ink-subtle">
              {embedded
                ? '将标注到所选正文'
                : '支持 Ctrl+Enter 快捷发表 · 仅发布到本页讨论区'}
            </span>
            <Button
              type="submit"
              variant="accent"
              size="sm"
              disabled={!draft.trim() || submitting}
              className="[@media(pointer:coarse)]:min-h-10"
            >
              <Send size={12} />
              <span>{submitting ? '发送中…' : pendingQuote ? '发布批注' : '发布讨论'}</span>
            </Button>
          </div>
        </form>
      )}
    </section>
  );
};
