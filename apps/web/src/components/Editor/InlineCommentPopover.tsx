import React, { useCallback, useEffect, useId, useRef } from 'react';
import { MessageSquare, X, Send, CheckCircle2, Trash2 } from 'lucide-react';
import { CommentDto } from '@syncnote/shared';
import { Avatar, Badge, Button, Input, Textarea } from '../ui';
import { cn } from '../../lib/utils';
import { splitQuoteAndBody } from './commentHelpers';

export interface InlineCommentCreatorProps {
  creatorRef: React.RefObject<HTMLDivElement>;
  position: { top: number; left: number };
  selectedText?: string;
  text: string;
  onChangeText: (val: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}

export const InlineCommentCreator: React.FC<InlineCommentCreatorProps> = ({
  creatorRef,
  position,
  selectedText,
  text,
  onChangeText,
  onSubmit,
  onClose,
}) => {
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, []);

  const handleCloseWithFocusReturn = useCallback(() => {
    const prev = previousFocusRef.current;
    onClose();
    requestAnimationFrame(() => {
      if (prev?.isConnected) prev.focus({ preventScroll: true });
    });
  }, [onClose]);

  return (
    <div
      ref={creatorRef}
      role="dialog"
      aria-label="添加划词批注"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.stopPropagation();
          handleCloseWithFocusReturn();
        }
      }}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        top: `${position.top}px`,
        left: `${position.left}px`,
        zIndex: 60,
      }}
      className="nt-popover w-80 max-w-[calc(100vw-1.5rem)] p-3 animate-in fade-in zoom-in-95 duration-150 select-none text-xs"
    >
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold text-ink">
          <MessageSquare size={13} className="text-status-wip" />
          <span>添加划词批注</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={handleCloseWithFocusReturn}
          aria-label="关闭划词批注"
        >
          <X size={13} />
        </Button>
      </div>
      {selectedText && (
        <div className="mb-2 truncate rounded-md border-l-2 border-status-wip bg-surface px-2.5 py-1.5 text-[11px] italic text-ink-muted">
          “{selectedText}”
        </div>
      )}
      <Textarea
        autoFocus
        uiSize="sm"
        rows={3}
        value={text}
        onChange={(e) => onChangeText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            onSubmit();
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            handleCloseWithFocusReturn();
          }
        }}
        placeholder="写下你的批注与意见 (Ctrl+Enter 发送)..."
        className="mb-2 resize-none"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10px] text-ink-subtle">Ctrl+Enter 发送</span>
        <div className="flex items-center gap-1.5">
          <Button type="button" variant="ghost" size="sm" onClick={handleCloseWithFocusReturn}>
            取消
          </Button>
          <Button
            type="button"
            variant="accent"
            size="sm"
            onClick={onSubmit}
            disabled={!text.trim()}
          >
            <Send size={11} />
            <span>发送批注</span>
          </Button>
        </div>
      </div>
    </div>
  );
};

export interface InlineCommentThreadCardProps {
  cardRef: React.RefObject<HTMLDivElement>;
  position: { top: number; left: number };
  comment: CommentDto | undefined;
  isEditorReadOnly?: boolean;
  canComment?: boolean;
  canResolve?: boolean;
  canDelete?: boolean;
  replyText: string;
  busy?: boolean;
  onChangeReplyText: (val: string) => void;
  onAddReply: (commentId: string) => void;
  onToggleResolve: (commentId: string) => void;
  onDelete: (commentId: string, anchorMarkId?: string | null) => void;
  onClose: () => void;
}

export const InlineCommentThreadCard: React.FC<InlineCommentThreadCardProps> = ({
  cardRef,
  position,
  comment,
  isEditorReadOnly = false,
  canComment,
  canResolve,
  canDelete,
  replyText,
  busy = false,
  onChangeReplyText,
  onAddReply,
  onToggleResolve,
  onDelete,
  onClose,
}) => {
  const replyInputId = useId();
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const allowReply = canComment ?? !isEditorReadOnly;
  const allowResolve = canResolve ?? !isEditorReadOnly;
  const allowDelete = canDelete ?? !isEditorReadOnly;

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const card = cardRef.current;
    if (card && !card.contains(document.activeElement)) {
      card.focus({ preventScroll: true });
    }
  }, [cardRef]);

  const handleCloseWithFocusReturn = useCallback(() => {
    const prev = previousFocusRef.current;
    onClose();
    requestAnimationFrame(() => {
      if (prev?.isConnected) prev.focus({ preventScroll: true });
    });
  }, [onClose]);

  const authorLabel = comment?.authorName || comment?.guestName || '匿名作者';
  const { quote, body } = splitQuoteAndBody(comment?.content || '');

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-label="划词批注详情"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.stopPropagation();
          handleCloseWithFocusReturn();
        }
      }}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        top: `${position.top}px`,
        left: `${position.left}px`,
        zIndex: 60,
      }}
      className="nt-popover w-[336px] max-w-[calc(100vw-1.5rem)] p-3.5 animate-in fade-in zoom-in-95 duration-150 text-xs"
    >
      {!comment ? (
        <div className="py-2 text-center text-ink-subtle">
          <span>批注已移除或暂未同步</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleCloseWithFocusReturn}
            className="ml-2 text-accent"
          >
            关闭
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Avatar
                size="xs"
                src={comment.authorAvatar}
                name={authorLabel}
                fallback="访"
                className="border-status-wip/30 bg-status-wip/15 text-status-wip"
              />
              <div className="truncate text-xs font-semibold text-ink">{authorLabel}</div>
              <span className="font-mono-tabular shrink-0 text-[10px] text-ink-subtle">
                {comment.createdAt
                  ? new Date(comment.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : ''}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {comment.isResolved && (
                <Badge variant="ready" className="gap-0.5 px-1.5 py-0 text-[10px]">
                  <CheckCircle2 size={10} />
                  <span>已解决</span>
                </Badge>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={handleCloseWithFocusReturn}
                aria-label="关闭批注详情"
              >
                <X size={13} />
              </Button>
            </div>
          </div>

          {quote && <blockquote className="ml-7 border-l-2 border-line pl-2 text-xs text-ink-muted">“{quote}”</blockquote>}
          <div className="whitespace-pre-wrap pl-7 text-xs leading-relaxed text-ink">
            {body}
          </div>

          {comment.replies && comment.replies.length > 0 && (
            <div className="space-y-2 border-t border-line pl-7 pt-1.5">
              {comment.replies.map((reply) => (
                <div key={reply.id} className="rounded-md bg-surface p-2">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] font-medium text-ink">
                      {reply.authorName || reply.guestName || '协同成员'}
                    </span>
                    <span className="font-mono-tabular shrink-0 text-[9px] text-ink-subtle">
                      {reply.createdAt
                        ? new Date(reply.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : ''}
                    </span>
                  </div>
                  <div className="whitespace-pre-wrap text-[11px] text-ink-muted">
                    {reply.content}
                  </div>
                </div>
              ))}
            </div>
          )}

          {allowReply && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (replyText.trim() && !busy) onAddReply(comment.id);
              }}
              className="flex items-center gap-1.5 pl-7 pt-1"
            >
              <label htmlFor={replyInputId} className="sr-only">
                回复批注
              </label>
              <Input
                id={replyInputId}
                uiSize="sm"
                type="text"
                value={replyText}
                onChange={(e) => onChangeReplyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault();
                }}
                placeholder="回复批注..."
                className="flex-1"
              />
              <Button
                type="submit"
                variant="accent"
                size="icon"
                aria-label="发送回复"
                disabled={!replyText.trim() || busy}
                className="[@media(pointer:coarse)]:min-h-10 [@media(pointer:coarse)]:min-w-10"
              >
                <Send size={11} />
              </Button>
            </form>
          )}

          {(allowResolve || allowDelete) && (
            <div className="flex items-center justify-between border-t border-line pl-7 pt-1.5 text-[11px]">
              {allowResolve ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => onToggleResolve(comment.id)}
                  className={cn(
                    'h-6 px-1.5 text-[11px] [@media(pointer:coarse)]:min-h-10',
                    comment.isResolved
                      ? 'text-ink-muted'
                      : 'font-medium text-status-ready hover:text-status-ready',
                  )}
                >
                  <CheckCircle2 size={12} />
                  <span>{comment.isResolved ? '重新打开' : '标记已解决'}</span>
                </Button>
              ) : (
                <span />
              )}
              {allowDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => onDelete(comment.id, comment.anchorMarkId)}
                  className="h-6 px-1.5 text-[11px] text-status-danger hover:bg-status-danger/10 hover:text-status-danger [@media(pointer:coarse)]:min-h-10"
                >
                  <Trash2 size={11} />
                  <span>删除</span>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
