import React, { useId } from 'react';
import { MessageSquare, X, Send, CheckCircle2, Trash2 } from 'lucide-react';
import { CommentDto } from '@syncnote/shared';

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
}) => (
  <div
    ref={creatorRef}
    onClick={(e) => e.stopPropagation()}
    style={{
      position: 'fixed',
      top: `${position.top}px`,
      left: `${position.left}px`,
      zIndex: 60,
    }}
    className="nt-popover p-3 w-80 animate-in fade-in zoom-in-95 duration-150 select-none text-xs"
  >
    <div className="flex items-center justify-between mb-2">
      <div className="flex items-center gap-1.5 font-semibold text-[var(--nt-ink)]">
        <MessageSquare size={13} className="text-amber-500" />
        <span>添加划词批注</span>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="关闭划词批注"
        className="text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] p-0.5 rounded"
      >
        <X size={13} />
      </button>
    </div>
    {selectedText && (
      <div className="text-[11px] text-[var(--nt-muted)] bg-[var(--nt-surface)] px-2.5 py-1.5 rounded-md truncate border-l-2 border-amber-500 mb-2 italic">
        “{selectedText}”
      </div>
    )}
    <textarea
      autoFocus
      rows={3}
      value={text}
      onChange={(e) => onChangeText(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          onSubmit();
        }
        if (e.key === 'Escape') onClose();
      }}
      placeholder="写下你的批注与意见 (Ctrl+Enter 发送)..."
      className="nt-input w-full text-xs p-2 resize-none mb-2"
    />
    <div className="flex items-center justify-between">
      <span className="text-[10px] text-[var(--nt-subtle)]">Ctrl+Enter 发送</span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onClose}
          className="px-2.5 py-1 rounded text-xs text-[var(--nt-muted)] hover:bg-[var(--nt-hover)]"
        >
          取消
        </button>
        <button
          type="button"
          onClick={onSubmit}
          disabled={!text.trim()}
          className="flex items-center gap-1 px-3 py-1 rounded text-xs font-medium bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-40"
        >
          <Send size={11} />
          <span>发送批注</span>
        </button>
      </div>
    </div>
  </div>
);

export interface InlineCommentThreadCardProps {
  cardRef: React.RefObject<HTMLDivElement>;
  position: { top: number; left: number };
  comment: CommentDto | undefined;
  isEditorReadOnly?: boolean;
  canComment?: boolean;
  canResolve?: boolean;
  canDelete?: boolean;
  replyText: string;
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
  onChangeReplyText,
  onAddReply,
  onToggleResolve,
  onDelete,
  onClose,
}) => {
  const replyInputId = useId();
  const allowReply = canComment ?? !isEditorReadOnly;
  const allowResolve = canResolve ?? !isEditorReadOnly;
  const allowDelete = canDelete ?? !isEditorReadOnly;

  return (
  <div
    ref={cardRef}
    role="dialog"
    aria-label="划词批注详情"
    tabIndex={-1}
    onKeyDown={(e) => {
      if (e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
        e.stopPropagation();
        onClose();
      }
    }}
    onClick={(e) => e.stopPropagation()}
    style={{
      position: 'fixed',
      top: `${position.top}px`,
      left: `${position.left}px`,
      zIndex: 60,
    }}
    className="nt-popover p-3.5 w-[336px] max-w-[90vw] animate-in fade-in zoom-in-95 duration-150 text-xs"
  >
    {!comment ? (
      <div className="text-[var(--nt-subtle)] py-2 text-center">
        <span>批注已移除或暂未同步</span>
        <button type="button" onClick={onClose} className="ml-2 text-[var(--nt-accent)] hover:underline">
          关闭
        </button>
      </div>
    ) : (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold text-[10px]">
              {(comment.authorName || comment.guestName || 'U').slice(0, 1).toUpperCase()}
            </div>
            <div className="font-semibold text-[var(--nt-ink)] text-xs">
              {comment.authorName || comment.guestName || '匿名作者'}
            </div>
            <span className="text-[10px] text-[var(--nt-subtle)]">
              {comment.createdAt
                ? new Date(comment.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : ''}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {comment.isResolved && (
              <span className="text-[10px] bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 rounded font-medium flex items-center gap-0.5">
                <CheckCircle2 size={10} />
                已解决
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭批注详情"
              className="text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] p-0.5 rounded"
            >
              <X size={13} />
            </button>
          </div>
        </div>
        <div className="text-xs text-[var(--nt-ink)] leading-relaxed whitespace-pre-wrap pl-7">
          {comment.content}
        </div>
        {comment.replies && comment.replies.length > 0 && (
          <div className="pl-7 space-y-2 pt-1 border-t border-[var(--nt-line)]">
            {comment.replies.map((reply) => (
              <div key={reply.id} className="bg-[var(--nt-surface)] p-2 rounded-md">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-[var(--nt-ink)] text-[11px]">
                    {reply.authorName || reply.guestName || '协同成员'}
                  </span>
                  <span className="text-[9px] text-[var(--nt-subtle)]">
                    {reply.createdAt
                      ? new Date(reply.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : ''}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--nt-muted)] whitespace-pre-wrap">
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
              if (replyText.trim()) onAddReply(comment.id);
            }}
            className="pl-7 pt-1 flex items-center gap-1.5"
          >
            <label htmlFor={replyInputId} className="sr-only">
              回复批注
            </label>
            <input
              id={replyInputId}
              type="text"
              value={replyText}
              onChange={(e) => onChangeReplyText(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              }}
              placeholder="回复批注..."
              className="nt-input flex-1 text-xs px-2 py-1"
            />
            <button
              type="submit"
              aria-label="发送回复"
              disabled={!replyText.trim()}
              className="p-1.5 bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] text-white rounded transition-colors disabled:opacity-30"
            >
              <Send size={11} />
            </button>
          </form>
        )}
        {(allowResolve || allowDelete) && (
          <div className="flex items-center justify-between pt-1 border-t border-[var(--nt-line)] pl-7 text-[11px]">
            {allowResolve ? (
              <button
                type="button"
                onClick={() => onToggleResolve(comment.id)}
                className={`flex items-center gap-1 hover:underline ${
                  comment.isResolved ? 'text-[var(--nt-muted)]' : 'text-emerald-600 font-medium'
                }`}
              >
                <CheckCircle2 size={12} />
                <span>{comment.isResolved ? '重新打开' : '标记已解决'}</span>
              </button>
            ) : (
              <span />
            )}
            {allowDelete && (
              <button
                type="button"
                onClick={() => onDelete(comment.id, comment.anchorMarkId)}
                className="text-rose-500 hover:text-rose-600 flex items-center gap-0.5 hover:underline"
              >
                <Trash2 size={11} />
                <span>删除</span>
              </button>
            )}
          </div>
        )}
      </div>
    )}
  </div>
  );
};
