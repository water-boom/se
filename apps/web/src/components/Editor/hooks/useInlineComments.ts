import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { toast } from 'sonner';
import { type CommentDto, DocPermission, canResolveComment, isAtLeastEdit } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { formatApiErrorMessage } from '../../../lib/errorMessage';
import { scrollToCommentAnchorElement } from '../commentHelpers';
import {
  contentWithDiscussionQuote, discussionSelectionIssue, liveDiscussionAnchorIds, persistThenPlaceAnchor,
} from '../discussionAnchors';
import { createDiscussionSession, type DiscussionWrite } from '../discussionSession';

export interface UseInlineCommentsParams {
  docId: string;
  workspaceId?: string;
  actorId?: string;
  token: string;
  editor: Editor | null;
  isEditorReadOnly: boolean;
  canEditContent?: boolean;
  canComment: boolean;
  effectivePermission: DocPermission;
  onOpenCommentsInspector: () => void;
}

export function useInlineComments({
  docId, workspaceId, actorId, token, editor, isEditorReadOnly, canEditContent, canComment,
  effectivePermission, onOpenCommentsInspector,
}: UseInlineCommentsParams) {
  const session = useMemo(createDiscussionSession, [docId, workspaceId, actorId]);
  const [activeComment, setActiveComment] = useState<{
    session: typeof session; id: string; position: { top: number; left: number };
  } | null>(null);
  const [loaded, setLoaded] = useState<{ session: typeof session; items: CommentDto[] }>(
    () => ({ session, items: canComment && docId ? kbStore.getComments(docId) : [] }),
  );
  const [status, setStatus] = useState<{ session: typeof session; phase: 'idle' | 'loading' | 'error' }>();
  const [refreshAttempt, setRefreshAttempt] = useState(0);
  const [anchors, setAnchors] = useState<{ session: typeof session; editor: Editor; ids: Set<string> }>();
  const commentThreadCardRef = useRef<HTMLDivElement>(null);
  const current = useRef({ session, editor, isEditorReadOnly, canEditContent, canComment, effectivePermission, actorId });
  current.current = { session, editor, isEditorReadOnly, canEditContent, canComment, effectivePermission, actorId };
  const activeSession = useRef<typeof session>();
  const allowedSession = () => current.current.session === session && current.current.canComment;
  const canUpdateUi = () => allowedSession() && activeSession.current === session;

  useEffect(() => {
    activeSession.current = session;
    return () => { if (activeSession.current === session) activeSession.current = undefined; };
  }, [session]);

  useEffect(() => {
    if (!docId || !canComment) return;
    const syncComments = () => setLoaded({ session, items: [...kbStore.getComments(docId)] });
    syncComments();
    return kbStore.subscribe(syncComments);
  }, [docId, session, canComment]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || !docId || !canComment) return;
    const sync = () => {
      const ids = liveDiscussionAnchorIds(editor.state.doc);
      setAnchors((previous) => {
        if (previous?.session === session && previous.editor === editor && previous.ids.size === ids.size
          && Array.from(ids).every((id) => previous.ids.has(id))) return previous;
        return { session, editor, ids };
      });
    };
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) sync();
    };
    sync();
    editor.on('transaction', changed);
    return () => { editor.off('transaction', changed); };
  }, [session, editor, docId, canComment]);

  useEffect(() => {
    if (!token || !docId || !canComment) return;
    let disposed = false;
    let busy = false;
    const refresh = async (foreground = false) => {
      if (busy || disposed || (document.visibilityState === 'hidden' && !foreground)) return;
      if (!navigator.onLine) {
        setStatus({ session, phase: 'error' });
        return;
      }
      busy = true;
      if (foreground) setStatus({ session, phase: 'loading' });
      try {
        await kbStore.loadComments(docId, { reportFailures: true });
        if (!disposed) setStatus({ session, phase: 'idle' });
      } catch {
        if (!disposed) setStatus({ session, phase: 'error' });
      } finally {
        busy = false;
      }
    };
    const visible = () => { void refresh(); };
    void refresh(true);
    const timer = window.setInterval(visible, 12_000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', visible);
    window.addEventListener('online', visible);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', visible);
      window.removeEventListener('online', visible);
    };
  }, [docId, token, session, canComment, refreshAttempt]);

  useEffect(() => {
    if (!docId) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && commentThreadCardRef.current
        && !commentThreadCardRef.current.contains(target)
        && !target.closest('.syncnote-comment-mark')) setActiveComment(null);
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, [docId]);

  const activeCommentId = activeComment?.session === session && canComment ? activeComment.id : null;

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
  }, [activeCommentId, loaded, editor, canComment, session]);

  const openCommentPopoverFromMark = useCallback((markEl: HTMLElement): boolean => {
    const id = markEl.getAttribute('data-comment-id');
    if (!id || !canComment) return false;
    const rect = markEl.getBoundingClientRect();
    setActiveComment({
      session, id,
      position: {
        top: Math.max(56, Math.min(window.innerHeight - 280, rect.bottom + 8)),
        left: Math.max(12, Math.min(window.innerWidth - 348, rect.left)),
      },
    });
    return true;
  }, [canComment, session]);

  const openSelectionDiscussion = () => {
    if (!editor || editor.isDestroyed || isEditorReadOnly || !canComment) return;
    const { from, to } = editor.state.selection;
    const doc = editor.state.doc;
    const text = doc.textBetween(from, to, ' ');
    if (from === to || !text.trim()) {
      toast.info('先选中一段正文，再对选中的文字添加批注。');
      return;
    }
    session.changeQuote({ from, to, text, doc });
    onOpenCommentsInspector();
  };

  const runWrite = async (
    action: DiscussionWrite,
    perform: (ticket: NonNullable<ReturnType<typeof session.begin>>) => Promise<void>,
    fallback: string,
  ): Promise<boolean> => {
    if (!docId || !canUpdateUi()) return false;
    const ticket = session.begin(action);
    if (!ticket) return false;
    try {
      await perform(ticket);
      session.settle(ticket, { ok: true });
      return true;
    } catch (error) {
      const message = formatApiErrorMessage(error, fallback);
      session.settle(ticket, { ok: false, message });
      if (action.kind !== 'post' && canUpdateUi()) toast.error(message);
      return false;
    }
  };

  const publish = () => runWrite({ kind: 'post' }, async ({ draft }) => {
    const { quote } = draft;
    const content = draft.text.trim();
    if (!quote) {
      await kbStore.addComment(docId, content);
      return;
    }
    const original = current.current;
    const writer = original.editor;
    const missingSelection = '选区或编辑权限已变化。请重选正文，或取消引用后发布普通讨论。';
    const issue = !writer || original.isEditorReadOnly ? missingSelection : discussionSelectionIssue(writer, quote);
    if (issue || !writer) throw new Error(issue || missingSelection);

    const anchor = 'comment-' + (globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2));
    const result = await persistThenPlaceAnchor(
      () => kbStore.addComment(docId, contentWithDiscussionQuote(quote.text, content), anchor),
      (created) => {
        const active = current.current;
        if (!canUpdateUi() || active.editor !== writer || active.isEditorReadOnly
          || created.docId !== docId || created.anchorMarkId !== anchor
          || discussionSelectionIssue(writer, quote)) return false;
        const mark = writer.schema.marks.comment.create({ commentId: anchor, isResolved: created.isResolved });
        writer.view.dispatch(writer.state.tr.addMark(quote.from, quote.to, mark));
        return liveDiscussionAnchorIds(writer.state.doc).has(anchor);
      },
    );
    if (!result.anchored && canUpdateUi()) toast.info('讨论已发布并保留引用；选区已不适合定位，未添加正文高亮。');
  }, '讨论未发布，草稿仍保留。请稍后重试。');

  const findComment = (id: string) => kbStore.getComments(docId).find(
    (comment) => comment.id === id || comment.anchorMarkId === id,
  );
  const reply = (id: string) => runWrite({ kind: 'reply', id }, async (ticket) => {
    const text = ticket.reply?.text.trim();
    const item = findComment(id);
    if (!text || !item) throw new Error('这条讨论已不存在，未发送回复。');
    await kbStore.addReply(docId, item.id, text);
  }, '回复未发送，请稍后重试。');

  const toggleResolved = async (id: string) => {
    const item = findComment(id);
    if (!item || !canResolveComment(current.current.effectivePermission,
      Boolean(item.authorId && item.authorId === actorId), false)) return false;
    return runWrite({ kind: 'resolve', id: item.id }, async () => {
      await kbStore.toggleResolveComment(docId, item.id);
      const after = findComment(item.id);
      const active = current.current;
      const mayMutateMarks = active.canEditContent ?? !active.isEditorReadOnly;
      if (after && item.anchorMarkId && canUpdateUi() && mayMutateMarks && active.editor && !active.editor.isDestroyed) {
        active.editor.commands.resolveCommentById(item.anchorMarkId, after.isResolved);
      }
    }, '未能更改讨论状态，请稍后重试。');
  };

  const remove = async (id: string, anchorMarkId?: string | null) => {
    const item = findComment(id);
    if (!item || (!isAtLeastEdit(current.current.effectivePermission) && !(item.authorId && item.authorId === actorId))) return false;
    return runWrite({ kind: 'delete', id: item.id }, async () => {
      await kbStore.deleteComment(docId, item.id);
      if (!canUpdateUi()) return;
      setActiveComment((value) => value?.id === item.id || value?.id === item.anchorMarkId ? null : value);
      const active = current.current;
      const mark = anchorMarkId || item.anchorMarkId;
      const mayMutateMarks = active.canEditContent ?? !active.isEditorReadOnly;
      if (mark && mayMutateMarks && active.editor && !active.editor.isDestroyed) {
        active.editor.commands.removeCommentById(mark);
      }
    }, '未能删除讨论，请稍后重试。');
  };

  const scrollToCommentAnchor = useCallback((id: string) => {
    const mark = scrollToCommentAnchorElement(editor, id, { focus: true });
    if (!mark) toast.info('此处引用在当前正文中已不存在。讨论记录仍保留。');
    return Boolean(mark);
  }, [editor]);

  return {
    session,
    activeComment: activeComment?.session === session && canComment ? activeComment : null,
    closeActiveComment: () => setActiveComment(null),
    docComments: loaded.session === session && canComment ? loaded.items : [],
    commentSync: status?.session === session ? status.phase : token && canComment ? 'loading' : 'idle',
    refreshComments: () => setRefreshAttempt((value) => value + 1),
    commentThreadCardRef,
    openCommentPopoverFromMark,
    openSelectionDiscussion,
    hasLiveAnchor: (id: string) => Boolean(canComment && anchors?.session === session
      && anchors.editor === editor && anchors.ids.has(id)),
    publish, reply, toggleResolved, remove, scrollToCommentAnchor,
  };
}

export type DocumentDiscussionModel = ReturnType<typeof useInlineComments>;
