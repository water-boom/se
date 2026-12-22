import { useCallback, useEffect, useRef, useState } from 'react';
import { Editor } from '@tiptap/react';
import { toast } from 'sonner';
import { CommentDto } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { scrollToCommentAnchorElement } from '../commentHelpers';

export interface UseInlineCommentsParams {
  docId: string;
  token: string;
  editor: Editor | null;
  isEditorReadOnly: boolean;
  canComment: boolean;
  onOpenCommentsInspector: () => void;
}

export function useInlineComments({
  docId,
  token,
  editor,
  isEditorReadOnly,
  canComment,
  onOpenCommentsInspector,
}: UseInlineCommentsParams) {
  const [selectedCommentRange, setSelectedCommentRange] = useState<{
    from: number;
    to: number;
    text: string;
  } | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [activeCommentPos, setActiveCommentPos] = useState<{ top: number; left: number } | null>(
    null,
  );
  const [activeReplyText, setActiveReplyText] = useState('');
  const [docComments, setDocComments] = useState<CommentDto[]>(() => kbStore.getComments(docId));
  const commentThreadCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const syncComments = () => setDocComments([...kbStore.getComments(docId)]);
    syncComments();
    return kbStore.subscribe(syncComments);
  }, [docId]);

  useEffect(() => {
    if (!token) return;
    void kbStore.loadComments(docId);
  }, [docId, token]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (commentThreadCardRef.current && !commentThreadCardRef.current.contains(target)) {
        if (!target.closest('.syncnote-comment-mark')) setActiveCommentId(null);
      }
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, []);

  // Keep rendered anchor marks in sync with the active comment thread,
  // including after document or comment updates re-render mark DOM nodes.
  useEffect(() => {
    const syncActiveMarks = () => {
      const root = editor && !editor.isDestroyed ? editor.view.dom : document;
      const marks = Array.from(root.querySelectorAll<HTMLElement>('.syncnote-comment-mark'));
      for (const mark of marks) {
        const matchesActiveState = Boolean(
          activeCommentId && mark.getAttribute('data-comment-id') === activeCommentId,
        );
        const isFlashing =
          mark.classList.contains('nt-comment-flash') ||
          mark.getAttribute('data-comment-flash') === 'true';
        mark.classList.toggle('active', matchesActiveState || isFlashing);
        if (matchesActiveState) mark.setAttribute('data-comment-active', 'true');
        else mark.removeAttribute('data-comment-active');
      }
    };
    syncActiveMarks();
    if (!editor || editor.isDestroyed) return;
    editor.on('update', syncActiveMarks);
    return () => {
      editor.off('update', syncActiveMarks);
    };
  }, [activeCommentId, docComments, editor]);

  const openCommentPopoverFromMark = useCallback((markEl: HTMLElement): boolean => {
    const commentId = markEl.getAttribute('data-comment-id');
    if (!commentId) return false;
    const rect = markEl.getBoundingClientRect();
    setActiveCommentId(commentId);
    setActiveCommentPos({
      top: Math.max(56, Math.min(window.innerHeight - 280, rect.bottom + 8)),
      left: Math.max(12, Math.min(window.innerWidth - 348, rect.left)),
    });
    setActiveReplyText('');
    return true;
  }, []);

  const openSelectionDiscussion = useCallback(() => {
    if (!editor || isEditorReadOnly || !canComment) return;
    const { from, to } = editor.state.selection;
    const text = editor.state.doc.textBetween(from, to, ' ');
    if (from === to || !text.trim()) {
      toast.info('先选中一段正文，再对选中的文字添加批注。');
      return;
    }
    setSelectedCommentRange({ from, to, text });
    onOpenCommentsInspector();
  }, [canComment, editor, isEditorReadOnly, onOpenCommentsInspector]);

  const handleCreateInlineComment = useCallback(
    async (content: string) => {
      const trimmed = content.trim();
      if (!trimmed || !selectedCommentRange || !editor) return;
      const { from, to, text } = selectedCommentRange;
      const selectionStillMatches =
        from >= 1 &&
        to <= editor.state.doc.content.size &&
        from < to &&
        editor.state.doc.textBetween(from, to, ' ') === text;
      if (isEditorReadOnly || !selectionStillMatches) {
        throw new Error(
          isEditorReadOnly
            ? '当前文档不可编辑，无法添加锚点批注。'
            : '所选正文已变化，请重新划选文字后再添加批注。',
        );
      }

      const anchorMarkId = `comment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      editor
        .chain()
        .setTextSelection({ from, to })
        .setComment({ commentId: anchorMarkId, isResolved: false })
        .run();

      try {
        const created = await kbStore.addComment(docId, trimmed, anchorMarkId);
        setDocComments((prev) =>
          prev.some((c) => c.anchorMarkId === anchorMarkId || c.id === created.id)
            ? prev
            : [...prev, created],
        );
      } catch (err) {
        (editor?.commands as any)?.removeCommentById?.(anchorMarkId);
        throw err;
      }
      setSelectedCommentRange(null);
    },
    [docId, editor, isEditorReadOnly, selectedCommentRange],
  );

  const handleToggleResolveInline = useCallback(
    async (commentId: string) => {
      const existing = docComments.find((c) => c.id === commentId || c.anchorMarkId === commentId);
      const targetId = existing?.id || commentId;
      const nextResolved = !(existing?.isResolved ?? false);
      try {
        await kbStore.toggleResolveComment(docId, targetId);
      } catch (err) {
        toast.error(`更新批注状态失败：${err instanceof Error ? err.message : '请稍后重试'}`);
        return;
      }
      if (!isEditorReadOnly && (existing?.anchorMarkId || commentId)) {
        (editor?.commands as any)?.resolveCommentById?.(
          existing?.anchorMarkId || commentId,
          nextResolved,
        );
      }
      setDocComments((prev) =>
        prev.map((c) =>
          c.id === targetId || c.anchorMarkId === commentId ? { ...c, isResolved: nextResolved } : c,
        ),
      );
    },
    [docComments, docId, editor, isEditorReadOnly],
  );

  const handleAddInlineReply = useCallback(
    async (parentCommentId: string, overrideContent?: string) => {
      const trimmed = (overrideContent ?? activeReplyText).trim();
      if (!trimmed) return;
      const existing = docComments.find(
        (c) => c.id === parentCommentId || c.anchorMarkId === parentCommentId,
      );
      const targetParentId = existing?.id || parentCommentId;
      try {
        const reply = await kbStore.addReply(docId, targetParentId, trimmed);
        setDocComments((prev) =>
          prev.map((c) => {
            if (c.id !== targetParentId) return c;
            const existingReplies = c.replies || [];
            return existingReplies.some((item) => item.id === reply.id)
              ? c
              : { ...c, replies: [...existingReplies, reply] };
          }),
        );
        if (overrideContent === undefined) {
          setActiveReplyText('');
        }
      } catch (err) {
        toast.error(`回复讨论失败：${err instanceof Error ? err.message : '请稍后重试'}`);
        if (overrideContent !== undefined) throw err;
      }
    },
    [activeReplyText, docComments, docId],
  );

  const handleCreateDocComment = useCallback(
    async (content: string) => {
      const trimmed = content.trim();
      if (!trimmed) return;
      const created = await kbStore.addComment(docId, trimmed);
      setDocComments((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]));
    },
    [docId],
  );

  const scrollToCommentAnchor = useCallback(
    (anchorMarkId: string): boolean => {
      return Boolean(scrollToCommentAnchorElement(editor, anchorMarkId));
    },
    [editor],
  );

  const handleDeleteInlineComment = useCallback(
    async (commentId: string, anchorMarkId?: string | null) => {
      const existing = docComments.find((c) => c.id === commentId || c.anchorMarkId === commentId);
      const targetId = existing?.id || commentId;
      try {
        await kbStore.deleteComment(docId, targetId);
      } catch (err) {
        toast.error(`删除批注失败：${err instanceof Error ? err.message : '请稍后重试'}`);
        return;
      }
      setDocComments((prev) =>
        prev.filter((c) => c.id !== targetId && c.anchorMarkId !== commentId),
      );
      setActiveCommentId(null);
      setActiveCommentPos(null);
      const targetMarkId = anchorMarkId || existing?.anchorMarkId || commentId;
      if (!isEditorReadOnly && targetMarkId) {
        (editor?.commands as any)?.removeCommentById?.(targetMarkId);
      }
    },
    [docComments, docId, editor, isEditorReadOnly],
  );

  return {
    selectedCommentRange,
    setSelectedCommentRange,
    activeCommentId,
    setActiveCommentId,
    activeCommentPos,
    activeReplyText,
    setActiveReplyText,
    docComments,
    commentThreadCardRef,
    openCommentPopoverFromMark,
    openSelectionDiscussion,
    handleCreateInlineComment,
    handleToggleResolveInline,
    handleAddInlineReply,
    handleCreateDocComment,
    scrollToCommentAnchor,
    handleDeleteInlineComment,
  };
}
