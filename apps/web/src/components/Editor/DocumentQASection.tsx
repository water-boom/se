import React, { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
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
import { DiscussionComposer } from './DiscussionComposer';
import { createDiscussionSession, type DiscussionSession } from './discussionSession';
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

export interface DiscussionFocusRequest {
  threadId?: string;
  reply?: boolean;
}

export interface DocumentQASectionProps {
  docId: string;
  comments: CommentDto[];
  effectivePermission: DocPermission;
  currentUserId?: string;
  isLocked?: boolean;
  canComment: boolean;
  localDiscussion?: boolean;
  session?: DiscussionSession;
  onPublish?: () => Promise<boolean>;
  onCreateComment?: (content: string) => Promise<void>;
  onAddReply: (parentId: string, content: string) => Promise<boolean | void>;
  onToggleResolve: (commentId: string) => Promise<boolean | void>;
  onDeleteComment: (commentId: string, anchorMarkId?: string | null) => Promise<boolean | void>;
  commentSync?: 'idle' | 'loading' | 'error';
  onRefresh?: () => void;
  focusRequest?: DiscussionFocusRequest;
  hasLiveAnchor?: (anchorMarkId: string) => boolean;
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
  docId,
  comments,
  effectivePermission,
  currentUserId,
  isLocked = false,
  canComment,
  localDiscussion,
  session: providedSession,
  onPublish,
  onCreateComment,
  onAddReply,
  onToggleResolve,
  onDeleteComment,
  hasLiveAnchor,
  onJumpToAnchor,
  embedded = false,
  canCreate = true,
  loading = false,
  syncError = false,
  pendingQuote,
  onClearPendingQuote,
  commentSync = 'idle',
  onRefresh,
  focusRequest,
}) => {
  const [filter, setFilter] = useState<QAFilterMode>('all');
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const standalone = useMemo(createDiscussionSession, [docId, currentUserId]);
  const session = providedSession || standalone;
  const { pending, replies, draft, error: draftError } = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const sectionRef = useRef<HTMLElement>(null);
  const appliedFocusRequest = useRef<DiscussionFocusRequest>();
  const replyInputBaseId = useId();

  const threads = useMemo(() => comments.filter((item) => !item.parentId), [comments]);
  const counts = useMemo(() => {
    const resolved = threads.filter((item) => Boolean(item.isResolved)).length;
    return { all: threads.length, open: threads.length - resolved, resolved };
  }, [threads]);

  const filteredComments = useMemo(() => {
    if (filter === 'open') return threads.filter((item) => !item.isResolved);
    if (filter === 'resolved') return threads.filter((item) => Boolean(item.isResolved));
    return threads;
  }, [threads, filter]);

  useEffect(() => {
    const section = sectionRef.current;
    if (!focusRequest || !section || appliedFocusRequest.current === focusRequest) return;
    if (focusRequest.threadId && filter !== 'all') {
      setFilter('all');
      return;
    }
    const thread = Array.from(section.querySelectorAll<HTMLElement>('[data-discussion-thread]'))
      .find((element) => element.dataset.discussionThread === focusRequest.threadId);
    if (thread && focusRequest.reply && canComment && replyingToId !== focusRequest.threadId) {
      setReplyingToId(focusRequest.threadId!);
      return;
    }
    appliedFocusRequest.current = focusRequest;
    const target = focusRequest.reply ? thread?.querySelector<HTMLElement>('input') || thread || section : thread || section;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [focusRequest, filter, replyingToId, canComment]);

  const publish = async () => {
    if (!canComment || (embedded && !canCreate)) return false;
    if (onPublish) {
      const completed = await onPublish();
      if (completed && filter === 'resolved') setFilter('all');
      return completed;
    }
    if (!onCreateComment) return false;
    const ticket = session.begin({ kind: 'post' });
    if (!ticket) return false;
    try {
      await onCreateComment(ticket.draft.text.trim());
      session.settle(ticket, { ok: true });
      if (filter === 'resolved') setFilter('all');
      return true;
    } catch (error) {
      session.settle(ticket, { ok: false, message: formatApiErrorMessage(error, '讨论未发布，请稍后重试。') });
      return false;
    }
  };

  const handleReplySubmit = async (event: React.FormEvent, parentId: string) => {
    event.preventDefault();
    const text = session.getSnapshot().replies[parentId]?.text.trim();
    if (!text || !canComment || pending) return;
    if (providedSession) {
      const completed = await onAddReply(parentId, text);
      if (completed !== false && !session.getSnapshot().replies[parentId]?.text.trim()) {
        setReplyingToId((value) => value === parentId ? null : value);
      }
      return;
    }
    const ticket = session.begin({ kind: 'reply', id: parentId });
    if (!ticket) return;
    try {
      await onAddReply(parentId, text);
      session.settle(ticket, { ok: true });
      if (!session.getSnapshot().replies[parentId]?.text.trim()) setReplyingToId(null);
    } catch (error) {
      session.settle(ticket, { ok: false, message: '' });
      toast.error(formatApiErrorMessage(error, '回复未发送，请稍后重试。'));
    }
  };

  return (
    <section
      id={embedded ? undefined : 'noter-document-discussion'}
      ref={sectionRef}
      tabIndex={-1}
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
          : '文稿已定稿锁定，正文只读。仍可按权限发起讨论、回复和处理讨论状态。'}
        </Banner>
      )}

      {commentSync === 'error' && (
        <div role="status" className="mb-3 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
          {embedded ? '批注暂未更新。' : '讨论暂未更新。'}{onRefresh && <Button variant="outline" size="sm" onClick={onRefresh}>重试读取</Button>}
        </div>
      )}
      {loading && comments.length === 0 ? (
        <p role="status" className="py-8 text-center text-xs text-ink-muted">
          {embedded ? '正在读取本页批注…' : '正在读取本页讨论…'}
        </p>
      ) : syncError && comments.length === 0 ? null : commentSync === 'loading' && !threads.length ? (
        <p className="my-4 text-xs text-ink-muted" role="status">正在读取本页讨论…</p>
      ) : commentSync === 'error' && !threads.length ? null : filteredComments.length === 0 ? (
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
                  ? '可在下方提出疑问，或补充你对本页的建议。'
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
            const canLocate = Boolean(item.anchorMarkId && (hasLiveAnchor?.(item.anchorMarkId) ?? true));
            const isReplying = replyingToId === item.id;
            const isBusy = Boolean(pending);
            const replyDraft = replies[item.id]?.text || '';

            return (
              <article
                key={item.id}
                data-discussion-thread={item.id}
                tabIndex={-1}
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
                    {canLocate && (
                      <Badge variant="warning" className="gap-1 px-1.5 py-0 text-[10px]">
                        正文划词批注
                      </Badge>
                    )}
                    {quote && item.anchorMarkId && !canLocate && (
                      <span className="text-[11px] text-ink-muted">引用已保留，暂不可定位</span>
                    )}
                    {item.isResolved && (
                      <Badge variant="ready" className="gap-1 px-1.5 py-0 text-[10px]">
                        <Check size={10} />
                        已解决
                      </Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {canLocate && onJumpToAnchor && (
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
                        onClick={() => setReplyingToId((prev) => prev === item.id ? null : item.id)}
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
                        onClick={() => void onToggleResolve(item.id)}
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
                        onClick={() => void onDeleteComment(item.id, item.anchorMarkId)}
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
                      onChange={(e) => session.changeReply(item.id, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault();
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

      {embedded && canComment && pendingQuote && canCreate && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void publish();
          }}
          className="space-y-2.5 rounded-lg border border-line bg-surface p-2.5"
        >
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
          <label htmlFor={`${replyInputBaseId}-annotation`} className="block text-xs font-medium text-ink">
            添加批注
          </label>
          <Textarea
            id={`${replyInputBaseId}-annotation`}
            rows={2}
            value={draft.text}
            onChange={(event) => session.changeText(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                (event.ctrlKey || event.metaKey) &&
                !event.nativeEvent.isComposing &&
                event.keyCode !== 229
              ) {
                event.preventDefault();
                void publish();
              }
            }}
            placeholder="填写批注内容…"
            className="resize-none"
          />
          {draftError && (
            <p role="alert" className="text-xs text-status-danger">
              {draftError}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-ink-subtle">
              {localDiscussion ? '本地体验批注，不会同步到团队。' : '将标注到所选正文'}
            </span>
            <Button
              type="submit"
              variant="accent"
              size="sm"
              disabled={!draft.text.trim() || Boolean(pending)}
              className="[@media(pointer:coarse)]:min-h-10"
            >
              <Send size={12} />
              <span>{pending?.kind === 'post' ? '发送中…' : '发布批注'}</span>
            </Button>
          </div>
        </form>
      )}

      {!embedded && canComment && (onPublish || onCreateComment) && (
        <DiscussionComposer session={session} onPublish={publish} localOnly={localDiscussion} />
      )}
    </section>
  );
};
