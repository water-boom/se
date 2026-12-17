import { useId, useSyncExternalStore } from 'react';
import { Send, X } from 'lucide-react';
import { Button, Textarea } from '../ui';
import type { DiscussionSession } from './discussionSession';

export function DiscussionComposer({
  session, onPublish, compact = false, inputId, localOnly = false,
}: {
  session: DiscussionSession;
  onPublish: () => Promise<boolean>;
  compact?: boolean;
  inputId?: string;
  localOnly?: boolean;
}) {
  const autoId = useId();
  const id = inputId || autoId;
  const { draft, pending, error } = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  return (
    <form aria-label={compact ? '快速讨论' : '文末讨论'} className={compact
      ? 'noter-comment-compose shrink-0 space-y-2 border-b border-line px-3.5 py-3'
      : 'mt-5 space-y-2 rounded-md border border-line bg-surface px-3.5 py-3.5'}
      onSubmit={(event) => { event.preventDefault(); void onPublish(); }}>
      {draft.quote && (
        <div className="flex items-start justify-between gap-2 border-l-2 border-accent pl-2.5 text-xs text-ink-muted">
          <span className="line-clamp-2 break-all">引用正文：“{draft.quote.text}”</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="取消引用" title="取消引用"
            onClick={() => session.changeQuote(null)}>
            <X size={14} aria-hidden="true" />
          </Button>
        </div>
      )}
      <label htmlFor={id} className="block text-xs font-semibold text-ink">{compact ? '提问或补充' : '在文末写讨论'}</label>
      <Textarea id={id} rows={2} className="resize-y" value={draft.text}
        placeholder={draft.quote ? '就这段文字补充意见…' : '写下你的问题或建议…'}
        onChange={(event) => session.changeText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)
            && !event.nativeEvent.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            void onPublish();
          }
        }} />
      {error && <p role="alert" className="text-xs text-status-danger">{error}</p>}
      {localOnly && <p className="text-xs text-ink-muted">本地体验讨论，不会同步到团队。</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-ink-muted">
          {pending?.kind === 'post' ? '正在提交…' : draft.quote ? '将关联到所选正文' : '仅发布到本页'}
        </span>
        <Button type="submit" variant="accent" size="sm" className="noter-comment-action" disabled={!draft.text.trim() || Boolean(pending)}>
          <Send size={12} aria-hidden="true" />发布讨论
        </Button>
      </div>
    </form>
  );
}
