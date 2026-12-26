import { apiClient } from '../../services/apiClient';
import { FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, MessageSquare, RotateCcw, Send } from 'lucide-react';
import type { CommentDto } from '@syncnote/shared';
import { getShareAuthMeta, addShareComment, getShareComments, resolveShareComment } from '../../services/publicShare';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { Button, Input, Textarea } from '../ui';

interface ShareDiscussionProps {
  token: string;
  docId: string;
  accountName?: string;
  guestName: string;
  onGuestNameChange: (name: string) => void;
  switching: boolean;
  onDraftChange?: (hasDraft: boolean) => void;
  onWritePendingChange?: (pending: boolean) => void;
}

function AuthorLine({ item }: { item: CommentDto }) {
  const date = new Date(item.createdAt);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
      <strong className="max-w-full truncate text-[13px] font-semibold text-ink">
        {item.authorName || item.guestName || '外链访客'}
      </strong>
      {item.isGuest && <span>访客</span>}
      {!Number.isNaN(date.getTime()) && (
        <time dateTime={item.createdAt} className="tabular-nums">
          {date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
        </time>
      )}
      {item.isResolved && (
        <span className="inline-flex items-center gap-1 font-medium text-ink-muted">
          <Check size={14} aria-hidden="true" /> 已解决
        </span>
      )}
    </div>
  );
}

/** All mutable discussion state lives within a single chapter, never across share or document keys. */
export function ShareDiscussion(props: ShareDiscussionProps) {
  return <ChapterThread key={JSON.stringify([props.token, props.docId])} {...props} />;
}

function hasReplyDraft(drafts: Record<string, string>, acknowledgedReplyId?: string): boolean {
  return Object.entries(drafts).some(([id, text]) => id !== acknowledgedReplyId && Boolean(text.trim()));
}

function ChapterThread({
  token, docId, accountName, guestName, onGuestNameChange, switching, onDraftChange, onWritePendingChange,
}: ShareDiscussionProps) {
  const [items, setItems] = useState<CommentDto[] | null>(null);
  const [question, setQuestion] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mutation, setMutation] = useState('');
  const guestId = useId();
  const questionId = useId();
  const replyId = useId();
  const request = useRef(0);
  const writePending = useRef(false);
  const replyInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async (afterWrite = false) => {
    const run = ++request.current;
    setLoading(true);
    setError('');
    try {
      const list = await getShareComments(token, docId);
      if (request.current === run) setItems(list);
    } catch (err) {
      if (request.current === run) {
        setError(afterWrite
          ? '操作已提交，但未能更新讨论列表。请重新加载，不必重复提交。'
          : formatApiErrorMessage(err, '讨论读取失败，请重新加载。'));
      }
    } finally {
      if (request.current === run) setLoading(false);
    }
  }, [token, docId]);

  useEffect(() => {
    void refresh();
    return () => { request.current += 1; };
  }, [refresh]);

  useEffect(() => {
    if (replyTo) replyInput.current?.focus();
  }, [replyTo]);

  // An unacknowledged comment or reply is still a draft. A failed write must leave its text in place.
  const unsent = Boolean(question.trim()) || hasReplyDraft(drafts);
  useEffect(() => {
    onDraftChange?.(unsent);
    if (!unsent) return;
    const beforeLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', beforeLeave);
    return () => {
      onDraftChange?.(false);
      window.removeEventListener('beforeunload', beforeLeave);
    };
  }, [unsent, onDraftChange]);

  const reportWritePending = useCallback((pending: boolean) => {
    writePending.current = pending;
    onWritePendingChange?.(pending);
  }, [onWritePendingChange]);

  useEffect(() => () => {
    if (writePending.current) reportWritePending(false);
  }, [reportWritePending]);

  const paused = switching || loading || Boolean(mutation);
  const write = async (key: string, perform: () => Promise<CommentDto>, clear?: () => void) => {
    if (paused || writePending.current) return;
    const run = ++request.current;
    reportWritePending(true);
    setMutation(key);
    setError('');
    try {
      await perform();
      if (request.current !== run) return;
      clear?.();
    } catch (err) {
      if (request.current === run) setError(formatApiErrorMessage(err, '操作失败，请重试。'));
      return;
    } finally {
      if (request.current === run) {
        setMutation('');
        reportWritePending(false);
      }
    }
    // Reads after acknowledgement must not keep navigation locked.
    await refresh(true);
  };

  const submit = (event: FormEvent, parentId?: string) => {
    event.preventDefault();
    const content = (parentId ? drafts[parentId] : question)?.trim();
    if (!content) return;
    void write(
      parentId ? 'reply:' + parentId : 'question',
      () => {
        if (!accountName) return addShareComment(token, docId, content, guestName.trim() || undefined, parentId);
        const credential = getShareAuthMeta(token)?.shareAccessToken;
        if (!credential) throw new Error('请重新打开分享链接');
        return apiClient.createComment(docId, content, parentId, undefined, credential);
      },
      () => {
        if (!parentId) {
          setQuestion('');
          onDraftChange?.(hasReplyDraft(drafts));
        } else {
          setReplyTo('');
          setDrafts((previous) => ({ ...previous, [parentId]: '' }));
          onDraftChange?.(Boolean(question.trim()) || hasReplyDraft(drafts, parentId));
        }
      },
    );
  };

  return (
    <section id="share-discussion" aria-label="分享讨论" tabIndex={-1}
      className="mt-9 scroll-mt-20 border-t border-line-strong pt-5 print:hidden">
      <header className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <MessageSquare size={17} aria-hidden="true" className="text-accent" />
          本章讨论 {items && <span className="text-xs font-normal tabular-nums text-ink-muted">{items.length} 条</span>}
        </h2>
        <Button variant="ghost" disabled={paused} onClick={() => void refresh()}>刷新讨论</Button>
      </header>
      {loading && <p className="py-3 text-[13px] text-ink-muted" role="status">正在读取讨论…</p>}
      {error && <p className="py-2 text-[13px] text-status-danger" role="alert">{error}</p>}
      {!loading && !error && !items?.length && (
        <p className="mt-2 text-[13px] text-ink-muted">还没有讨论。对这页内容有疑问，可以在下方提问。</p>
      )}
      <ol className="divide-y divide-line">
        {items?.map((item) => (
          <li key={item.id} className="py-4 text-sm leading-relaxed [overflow-wrap:anywhere]">
            <AuthorLine item={item} />
            <p className="mt-1.5 whitespace-pre-wrap text-ink">{item.content}</p>
            {!!item.replies?.length && (
              <ol className="my-3 space-y-3 border-l-2 border-accent-border pl-3">
                {item.replies.map((reply) => (
                  <li key={reply.id}>
                    <AuthorLine item={reply} />
                    <p className="mt-1 whitespace-pre-wrap text-ink">{reply.content}</p>
                  </li>
                ))}
              </ol>
            )}
            <div className="mt-1 flex flex-wrap gap-1">
              <Button variant="ghost" disabled={paused} aria-expanded={replyTo === item.id}
                onClick={() => setReplyTo(replyTo === item.id ? '' : item.id)}>
                <MessageSquare size={14} aria-hidden="true" />
                {replyTo === item.id ? '收起回复' : '回复'}
              </Button>
              <Button variant="ghost" disabled={paused}
                onClick={() => void write('state:' + item.id, () => resolveShareComment(token, item.id, !item.isResolved))}>
                {item.isResolved ? <RotateCcw size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                {item.isResolved ? '重新打开' : '标记解决'}
              </Button>
            </div>
            {replyTo === item.id && (
              <form className="mt-2 flex items-center gap-2" onSubmit={(event) => submit(event, item.id)}>
                <label htmlFor={replyId} className="sr-only">回复 {item.authorName || item.guestName || '访客'}</label>
                <Input ref={replyInput} id={replyId} value={drafts[item.id] || ''} maxLength={10000}
                  onChange={(event) => setDrafts({ ...drafts, [item.id]: event.target.value })}
                  disabled={Boolean(mutation) || switching} placeholder="输入回复内容…" required />
                <Button type="submit" disabled={paused || !drafts[item.id]?.trim()}>
                  <Send size={14} aria-hidden="true" />{mutation === 'reply:' + item.id ? '发送中…' : '发送'}
                </Button>
              </form>
            )}
          </li>
        ))}
      </ol>
      <form onSubmit={(event) => submit(event)} className="mt-4 space-y-3 text-[13px]">
        {accountName ? <p className="text-ink-muted">以 {accountName} 的身份评论</p> : <div>
          <label htmlFor={guestId} className="mb-1.5 block font-medium">访客昵称（可选）</label>
          <Input id={guestId} autoCorrect="off" autoComplete="off" spellCheck={false}
            maxLength={50} placeholder="默认显示为外链访客" value={guestName} className="max-w-xs"
            disabled={Boolean(mutation) || switching} onChange={(event) => onGuestNameChange(event.target.value)} />
        </div>}
        <div>
          <label htmlFor={questionId} className="mb-1.5 block font-medium">评论内容</label>
          <Textarea id={questionId} required value={question} maxLength={10000}
            disabled={Boolean(mutation) || switching}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)
                && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }} placeholder="提一个问题，或补充你的建议…" className="min-h-[96px] resize-y" />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-ink-muted">留言会显示在分享讨论中。</span>
          <Button type="submit" className="h-9" disabled={paused || !question.trim()}>
            {mutation === 'question' ? '正在提交…' : '发表评论'}
          </Button>
        </div>
      </form>
    </section>
  );
}
