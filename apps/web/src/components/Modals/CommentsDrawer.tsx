import React, { useState, useEffect } from 'react';
import { X, MessageSquare, Reply, CheckCircle2, Circle, Trash2, Send } from 'lucide-react';
import { CommentDto } from '@syncnote/shared';
import { kbStore } from '../../services/knowledgeBaseStore';

export interface CommentsDrawerProps {
  isOpen: boolean;
  docId: string;
  docTitle: string;
  onClose: () => void;
  onCommentsUpdated?: () => void;
}

export const CommentsDrawer: React.FC<CommentsDrawerProps> = ({
  isOpen,
  docId,
  onClose,
  onCommentsUpdated,
}) => {
  const [newCommentText, setNewCommentText] = useState('');
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [commentList, setCommentList] = useState<CommentDto[]>(() => kbStore.getComments(docId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen && docId) {
      let active = true;
      setCommentList([]);
      setError('');
      kbStore.loadComments(docId).then((list) => {
        if (active) setCommentList([...list]);
      }).catch((err) => {
        if (active) setError(`获取评论失败：${err instanceof Error ? err.message : '请稍后重试'}`);
      });
      return () => { active = false; };
    }
  }, [isOpen, docId]);

  const comments = commentList;

  if (!isOpen) return null;

  const runMutation = async (action: () => Promise<unknown>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError('');
    try {
      await action();
      setCommentList([...kbStore.getComments(docId)]);
      onCommentsUpdated?.();
      return true;
    } catch (err) {
      setError(`操作失败：${err instanceof Error ? err.message : '请稍后重试'}`);
      return false;
    } finally { setBusy(false); }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCommentText.trim()) return;
    if (await runMutation(() => kbStore.addComment(docId, newCommentText.trim()))) setNewCommentText('');
  };

  const handleAddReply = async (parentId: string) => {
    if (!replyText.trim()) return;
    if (await runMutation(() => kbStore.addReply(docId, parentId, replyText.trim()))) {
      setReplyText('');
      setReplyTargetId(null);
    }
  };

  const handleToggleResolve = (commentId: string) => {
    void runMutation(() => kbStore.toggleResolveComment(docId, commentId));
  };

  const handleDelete = (commentId: string) => {
    void runMutation(() => kbStore.deleteComment(docId, commentId));
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 overflow-hidden bg-black/30 backdrop-blur-sm flex justify-end animate-in fade-in duration-200 overscroll-contain"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="comments-drawer-title"
        className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col border-l border-[#e2e8e1]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e2e8e1] bg-[#f7f9f5]/70">
          <div className="flex items-center gap-2">
            <MessageSquare size={17} className="text-[#203d32]" aria-hidden="true" />
            <h2 id="comments-drawer-title" className="text-sm font-semibold text-[#203d32]">行内批注与讨论 ({comments.length})</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭讨论面板"
            className="p-1.5 hover:bg-[#e6f0e8] rounded-lg text-[#203d32]/60 hover:text-[#203d32] transition-colors"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Input Box for New Comment */}
        {error && <p role="alert" className="px-4 py-2 text-xs text-red-600 bg-red-50 border-b border-[#e2e8e1]">{error}</p>}
        <div className="p-4 border-b border-[#e2e8e1] bg-[#f7f9f5]">
          <form onSubmit={handleAddComment} className="flex flex-col gap-2.5">
            <textarea
              rows={2}
              value={newCommentText}
              onChange={(e) => setNewCommentText(e.target.value)}
              placeholder="添加针对本文档的划词批注或讨论..."
              className="w-full p-2.5 text-xs bg-white border border-[#e2e8e1] rounded-lg outline-none focus:border-[#287d67] focus:ring-1 focus:ring-[#287d67]/20 resize-none text-[#203d32] placeholder-[#203d32]/40 transition-all"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || !newCommentText.trim()}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#287d67] text-white rounded-lg text-xs font-medium hover:bg-[#195a47] shadow-sm disabled:opacity-40 transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                <Send size={12} />
                <span>发布批注</span>
              </button>
            </div>
          </form>
        </div>

        {/* Comments List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white">
          {comments.length === 0 ? (
            <div className="text-center py-12 text-xs text-[#203d32]/50">
              暂无批注讨论，可以在上方输入框添加首条意见
            </div>
          ) : (
            comments.map((cmt) => (
              <div
                key={cmt.id}
                className={`p-3.5 rounded-xl border text-xs space-y-2.5 transition-all ${
                  cmt.isResolved
                    ? 'bg-[#f7f9f5] border-[#e2e8e1] opacity-75'
                    : 'bg-white border-[#e2e8e1] hover:border-[#287d67]/30 shadow-sm'
                }`}
              >
                {/* Author Info & Status Toggle */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <img
                      src={cmt.authorAvatar || '/avatars/blue.svg'}
                      alt={cmt.authorName}
                      className="w-5 h-5 rounded-full object-cover"
                    />
                    <span className="font-semibold text-[#203d32]">{cmt.authorName}</span>
                    <span className="text-[11px] text-[#203d32]/50">
                      {new Date(cmt.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleResolve(cmt.id)}
                      className="p-1 hover:bg-[#e6f0e8] rounded text-[#203d32]/60 hover:text-emerald-600 transition-colors"
                      title={cmt.isResolved ? '标记为未解决' : '标记为已解决'}
                    >
                      {cmt.isResolved ? (
                        <CheckCircle2 size={15} className="text-emerald-600 fill-emerald-100" />
                      ) : (
                        <Circle size={15} />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(cmt.id)}
                      className="p-1 hover:bg-[#e6f0e8] rounded text-[#203d32]/60 hover:text-red-600 transition-colors"
                      title="删除此批注"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* Content */}
                <div className="text-[#203d32] leading-relaxed font-sans">{cmt.content}</div>

                {/* Replies Thread */}
                {cmt.replies && cmt.replies.length > 0 && (
                  <div className="pl-3 border-l-2 border-[#e2e8e1] space-y-2 pt-1">
                    {cmt.replies.map((reply) => (
                      <div key={reply.id} className="text-[11px] space-y-1">
                        <div className="flex items-center gap-1.5 text-[#203d32]/70 font-medium">
                          <img
                            src={reply.authorAvatar || '/avatars/blue.svg'}
                            alt={reply.authorName}
                            className="w-4 h-4 rounded-full"
                          />
                          <span>{reply.authorName}</span>
                          <span className="text-[10px] text-[#203d32]/40">
                            {new Date(reply.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div className="text-[#203d32] pl-5">{reply.content}</div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Inline Reply Form */}
                {replyTargetId === cmt.id ? (
                  <div className="pt-2 flex items-center gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter') handleAddReply(cmt.id);
                        if (e.key === 'Escape') setReplyTargetId(null);
                      }}
                      placeholder="回复讨论... (Enter 发送)"
                      className="flex-1 px-2.5 py-1 text-xs bg-[#f7f9f5] border border-[#e2e8e1] rounded-lg outline-none focus:border-[#287d67] text-[#203d32]"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => handleAddReply(cmt.id)}
                      className="px-2.5 py-1 bg-[#287d67] text-white rounded-lg text-xs hover:bg-[#195a47] font-medium transition-colors cursor-pointer"
                    >
                      发送
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplyTargetId(null)}
                      className="px-2.5 py-1 bg-[#e6f0e8] text-[#203d32] rounded-lg text-xs hover:bg-[#d6e4d9] transition-colors cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setReplyTargetId(cmt.id);
                        setReplyText('');
                      }}
                      className="text-[11px] text-[#287d67] hover:underline flex items-center gap-1 font-medium transition-colors"
                    >
                      <Reply size={12} />
                      <span>回复讨论</span>
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
