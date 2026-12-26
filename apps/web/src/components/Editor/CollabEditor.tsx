import './documentWorkbench.css';
import 'katex/dist/katex.min.css';
import React, { useEffect, useState, useRef, useCallback, useMemo, useSyncExternalStore } from 'react';
import { useEditor, useEditorState, EditorContent } from '@tiptap/react';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import MarkdownIt from 'markdown-it';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { Plus, ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import {
  DocPermission,
  UserRole,
  canResolveComment,
  canViewHistoryOrAudit,
  isAtLeastEdit,
  isDocAdmin,
} from '@syncnote/shared';
import { kbStore } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { deriveDocumentNavigation, type VisibleDocumentDirectory } from '../../services/sidebarDirectoryProjection';
import { CalloutType } from './extensions/CalloutExtension';
import { buildContentExtensions } from './extensions';
import { DocumentOutline, InspectorTab } from '../Outline/DocumentOutline';
import { markdownToHtml } from './markdownToHtml';
import { DocumentMetaBar } from './DocumentMetaBar';
import { ReadOnlyDocument } from './ReadOnlyDocument';
import { resolveDocumentCreatorName } from './documentProvenance';
import { SubpageGallery } from './SubpageGallery';
import { RelatedTagDocs } from './RelatedTagDocs';
import { SlashMenu, type SlashCommandItem } from './SlashMenu';
import { BubbleToolbar } from './BubbleToolbar';
import { BlockDragHandle } from './BlockDragHandle';
import { getTopLevelBlockRanges } from './blockReorder';
import { EditorHeader } from './EditorHeader';
import { EditorStatusBar } from './EditorStatusBar';
import { FormattingToolbar, readFormattingToolbarInset } from './FormattingToolbar';
import { InlineCommentThreadCard } from './InlineCommentPopover';
import { DocumentQASection, type DiscussionFocusRequest } from './DocumentQASection';
import { splitDocumentAndAnchoredComments } from './commentHelpers';
import { SaveTemplateDialog } from './SaveTemplateDialog';
import { CodeBlockCopyOverlay } from './CodeBlockCopyOverlay';
import { DocumentAccessFallback } from './DocumentAccessFallback';
import { useTheme } from '../../stores/themeStore';
import { CoverPlateArt } from './coverPlates';
import { resolveCollabWsUrl } from '../../config/endpoints';
import { copyTextToClipboard } from '../../lib/clipboard';
import { buildWorkspacePath } from '../../services/workspaceNavigation';
import { Banner, Button } from '../ui';
import { useCollabConnection, type CollabUser } from './hooks/useCollabConnection';
import {
  useDocumentMetadataSync,
  READ_FIRST_STORAGE_KEY,
  SHOW_TOOLBAR_STORAGE_KEY,
  getShowToolbarPreference,
  setShowToolbarPreference,
  getReadFirstPreference,
  setReadFirstPreference,
} from './hooks/useDocumentMetadataSync';
import { useDocumentLockActions } from './hooks/useDocumentLockActions';
import { useEditorAttachments } from './hooks/useEditorAttachments';
import { useEditorSlashMenu } from './hooks/useEditorSlashMenu';
import { useInlineComments } from './hooks/useInlineComments';
import {
  useSaveAsTemplate,
  OFFLINE_TEMPLATES_STORAGE_KEY,
  SAVE_TEMPLATE_CATEGORIES,
} from './hooks/useSaveAsTemplate';
import { useCodeBlockHover } from './hooks/useCodeBlockHover';

export {
  markdownToHtml,
  READ_FIRST_STORAGE_KEY,
  SHOW_TOOLBAR_STORAGE_KEY,
  OFFLINE_TEMPLATES_STORAGE_KEY,
  SAVE_TEMPLATE_CATEGORIES,
  getShowToolbarPreference,
  setShowToolbarPreference,
  getReadFirstPreference,
  setReadFirstPreference,
};
export type { SlashCommandItem, CollabUser };

const mdImporter = new MarkdownIt({ html: false, breaks: true });
const defaultWsUrl = resolveCollabWsUrl();

export interface CollabEditorProps {
  docId: string;
  visibleDirectory?: VisibleDocumentDirectory;
  title: string;
  currentUser: CollabUser;
  currentUserRole?: UserRole;
  serverUrl?: string;
  token?: string;
  ydoc?: Y.Doc;
  provider?: HocuspocusProvider;
  readOnly?: boolean;
  initialEditMode?: boolean;
  isFavorite?: boolean;
  workspaceName?: string;
  workspaceId?: string;
  isSidebarOpen?: boolean;
  isFocusMode?: boolean;
  onToggleSidebar?: () => void;
  onToggleFocusMode?: () => void;
  onToggleFavorite?: () => void;
  onTitleChange?: (newTitle: string) => boolean | void | Promise<boolean | void>;
  onOpenShare?: () => void;
  onInspectorFocus?: (target: HTMLElement) => void;
  shareAvailabilityNote?: string;
  onOpenVersions?: (versionId?: string | null, showDiff?: boolean, create?: boolean) => void;
  onOpenComments?: () => void;
  onOpenAttachments?: () => void;
  onAttachmentsUploaded?: (hasStandaloneFiles: boolean) => void;
  onExport?: (format: 'markdown' | 'html' | 'pdf' | 'docx') => void;
  commentCount?: number;
  requestedInspectorTab?: InspectorTab;
  inspectorDrawer?: InspectorTab | null;
  onInspectorDrawerChange?: (tab: InspectorTab | null) => void;
  onDismissRequestedInspectorTab?: () => void;
  canCreateDocuments?: boolean;
  onCreateSubpage?: () => void | Promise<void>;
  onDuplicateDoc?: () => void;
  onSelectDoc?: (docId: string) => void;
  onNavigateHome?: () => void;
  onOpenSearch?: () => void;
  onOpenTemplates?: (parentId?: string | null) => void;
  onOpenTopology?: () => void;
  onDocumentAccessLost?: () => void;
  onDocumentOpened?: (entry: { workspaceId: string; docId: string }) => void;
}

export const CollabEditor: React.FC<CollabEditorProps> = ({
  docId,
  visibleDirectory,
  title,
  currentUser,
  currentUserRole = UserRole.EDITOR,
  serverUrl = defaultWsUrl,
  token = '',
  ydoc: externalDoc,
  provider: externalProvider,
  readOnly: forceReadOnly = false,
  initialEditMode = false,
  isFavorite = false,
  workspaceName = '团队空间',
  workspaceId,
  isSidebarOpen = true,
  isFocusMode = false,
  onToggleSidebar,
  onToggleFocusMode,
  onToggleFavorite,
  onTitleChange,
  onOpenShare,
  onInspectorFocus,
  shareAvailabilityNote,
  onOpenVersions,
  onOpenComments,
  onOpenAttachments,
  onAttachmentsUploaded,
  onExport,
  requestedInspectorTab,
  inspectorDrawer,
  onInspectorDrawerChange,
  onDismissRequestedInspectorTab,
  onSelectDoc,
  canCreateDocuments = true,
  onCreateSubpage,
  onDuplicateDoc,
  onNavigateHome,
  onOpenSearch,
  onOpenTemplates,
  onOpenTopology,
  onDocumentAccessLost,
  onDocumentOpened,
}) => {
  const [readFirstEnabled, setReadFirstEnabled] = useState<boolean>(() => getReadFirstPreference());
  const [isViewOnlyMode, setIsViewOnlyMode] = useState<boolean>(() =>
    initialEditMode ? false : getReadFirstPreference(),
  );
  const readModeRef = useRef(isViewOnlyMode);
  readModeRef.current = isViewOnlyMode;
  const prevDocIdRef = useRef(docId);

  useEffect(() => {
    if (prevDocIdRef.current !== docId) {
      prevDocIdRef.current = docId;
      const pref = getReadFirstPreference();
      setReadFirstEnabled(pref);
      setIsViewOnlyMode(initialEditMode ? false : pref);
    }
  }, [docId, initialEditMode]);

  const canSaveSnapshotRef = useRef(false);
  const isEditorReadOnlyRef = useRef(false);
  const { resolved: resolvedTheme } = useTheme();

  const collab = useCollabConnection({
    docId,
    token,
    serverUrl,
    currentUser,
    externalDoc,
    externalProvider,
    forceReadOnly,
    readModeRef,
    canSaveSnapshotRef,
    onDocumentAccessLost,
  });

  const meta = useDocumentMetadataSync({
    docId,
    title,
    internalYdoc: collab.internalYdoc,
    isEditorReadOnlyRef,
    resolvedTheme,
    currentUserName: currentUser.name,
    onTitleChange,
  });

  // Navigation metadata changes on its own; it is not part of the editor or WS identity.
  const scopedNavigation = useMemo(
    () => visibleDirectory ? deriveDocumentNavigation(visibleDirectory, docId) : undefined,
    [visibleDirectory, docId],
  );
  const breadcrumbs = scopedNavigation?.breadcrumbs ?? meta.breadcrumbs;
  const adjacentDocs = scopedNavigation?.adjacent ?? meta.adjacentDocs;

  const currentIdentity =
    collab.documentIdentity?.docId === docId ? collab.documentIdentity : undefined;
  const cachedDocument = kbStore.findDoc(docId);
  const rosterWorkspaceId =
    currentIdentity?.workspaceId || cachedDocument?.workspaceId || workspaceId;
  const docCreatorName = rosterWorkspaceId
    ? resolveDocumentCreatorName(
        currentIdentity ? currentIdentity.creatorId : cachedDocument?.createdBy,
        kbStore.getMembers(rosterWorkspaceId),
      )
    : undefined;

  const myUserId = currentUser.id || apiClient.getCurrentUser()?.id || 'user-current';
  const lock = useDocumentLockActions({
    docId,
    myUserId,
    currentUserName: currentUser.name,
    onReviewAtUpdated: meta.setDocReviewAt,
  });

  const effectivePerm = collab.docEffectivePerm || kbStore.getDocEffectivePermission(docId);
  const canViewHistory = canViewHistoryOrAudit(effectivePerm, false);
  const canComment = effectivePerm !== DocPermission.NONE;
  const localDiscussion = !token && kbStore.getIsDemoMode();

  const isLocked = Boolean(lock.lockState.isLocked);
  const isLockedByMe =
    isLocked &&
    (lock.lockState.lockedBy === myUserId ||
      lock.lockState.lockedBy === 'user-current' ||
      (apiClient.getCurrentUser()?.id && lock.lockState.lockedBy === apiClient.getCurrentUser()?.id));
  const canUnlock =
    isLocked &&
    (isLockedByMe ||
      isDocAdmin(effectivePerm) ||
      currentUserRole === UserRole.OWNER ||
      currentUserRole === UserRole.ADMIN);

  const canSaveAsTemplate =
    !forceReadOnly &&
    (currentUserRole === UserRole.EDITOR ||
      currentUserRole === UserRole.ADMIN ||
      currentUserRole === UserRole.OWNER);

  const canSwitchReadMode =
    !forceReadOnly &&
    !collab.serverReadOnly &&
    isAtLeastEdit(effectivePerm) &&
    !isLocked &&
    (token ? collab.isSynced && collab.draftChecked && collab.isOnline : true);
  canSaveSnapshotRef.current = canSwitchReadMode;

  const handleCopyPageLink = useCallback(async () => {
    const targetUrl = docId
      ? `${window.location.origin}${buildWorkspacePath(workspaceId, docId)}`
      : window.location.href;
    const copied = await copyTextToClipboard(targetUrl);
    if (copied) toast.success('已复制页面链接');
    else toast.error('复制失败：请检查浏览器剪贴板权限或手动复制地址栏链接');
  }, [docId, workspaceId]);

  const changeReadMode = useCallback(
    (nextReadOnly: boolean) => {
      if (!nextReadOnly && !canSwitchReadMode) return;
      if (!nextReadOnly) collab.resumeDraft.current?.();
      setIsViewOnlyMode(nextReadOnly);
    },
    [canSwitchReadMode, collab.resumeDraft],
  );

  // 定稿治理锁、权限受限或主动开启阅读模式时进入只读态
  const isEditorReadOnly =
    forceReadOnly ||
    collab.serverReadOnly ||
    !isAtLeastEdit(effectivePerm) ||
    isLocked ||
    isViewOnlyMode ||
    (token ? !collab.isSynced || !collab.isOnline || !collab.draftChecked : false);
  isEditorReadOnlyRef.current = isEditorReadOnly;
  const showDocumentFormatting = !isEditorReadOnly && meta.showFormattingBar;

  // A per-document ACL can unlock editing even for a workspace viewer. It does
  // not grant the workspace capability of creating a document underneath it.
  const canCreateInWorkspace = canCreateDocuments && currentUserRole !== UserRole.VIEWER;
  const canCreateSubpages = canCreateInWorkspace && !isEditorReadOnly;

  const [standaloneInspector, setStandaloneInspector] = useState<InspectorTab | null>(null);
  const activeInspector = inspectorDrawer === undefined ? standaloneInspector : inspectorDrawer;
  const isOutlineOpen = activeInspector !== null;
  const inspectorTab = activeInspector ?? 'outline';
  const setActiveInspector = onInspectorDrawerChange ?? setStandaloneInspector;

  const toggleDiscussion = () => {
    if (isFocusMode) {
      if (!onInspectorDrawerChange) onToggleFocusMode?.();
      setActiveInspector('comments');
      return;
    }
    if (onOpenComments && onInspectorDrawerChange) {
      onOpenComments();
      return;
    }
    setActiveInspector(activeInspector === 'comments' ? null : 'comments');
  };

  const toggleOutline = () => {
    if (isFocusMode) onToggleFocusMode?.();
    setActiveInspector(activeInspector === 'outline' && !isFocusMode ? null : 'outline');
  };

  useEffect(() => {
    if (requestedInspectorTab && inspectorDrawer === undefined) {
      setStandaloneInspector(requestedInspectorTab);
    }
  }, [requestedInspectorTab, inspectorDrawer]);

  const canvasScrollRef = useRef<HTMLDivElement>(null);
  const [charCount, setCharCount] = useState<number>(0);
  const [isPlainEmptyParagraph, setIsPlainEmptyParagraph] = useState(true);
  const isHydratingRef = useRef(false);
  const seededYdocsRef = useRef<WeakSet<Y.Doc>>(new WeakSet());

  const slashKeyDownRef = useRef<(view: any, event: KeyboardEvent) => boolean>(() => false);
  const slashUpdateRef = useRef<(ed: any) => void>(() => {});

  const editor = useEditor(
    {
      extensions: [
        ...buildContentExtensions({ collaboration: true }),
        Collaboration.configure({ document: collab.internalYdoc }),
        ...(collab.provider
          ? [CollaborationCaret.configure({ provider: collab.provider, user: currentUser })]
          : []),
      ],
      editable: !isEditorReadOnly,
      editorProps: {
        attributes: { spellcheck: 'false' },
        handleKeyDown: (view, event) => slashKeyDownRef.current(view, event),
        handleScrollToSelection: (view) => {
          const scroll = canvasScrollRef.current;
          if (!scroll || scroll.dataset.formattingToolbar !== 'true' || !scroll.scrollTop) return false;
          // ProseMirror scrolls its selection against the scroller's physical edges.
          // Keep the caret in the part still visible below our sticky controls.
          const visibleTop = scroll.getBoundingClientRect().top + readFormattingToolbarInset(scroll);
          const coveredBy = visibleTop - view.coordsAtPos(view.state.selection.head).top;
          if (coveredBy > 0) scroll.scrollTop -= Math.ceil(coveredBy);
          return false; // Still allow normal bottom/horizontal scrolling.
        },
      },
      onUpdate: ({ editor: ed }) => {
        setCharCount(ed.state.doc.textContent.length);
        const canPersistOfflineContent =
          !isHydratingRef.current &&
          ed.isEditable &&
          (seededYdocsRef.current.has(collab.internalYdoc) ||
            Boolean(collab.provider) ||
            Boolean(externalProvider) ||
            ed.getText().trim().length > 0);
        if (canPersistOfflineContent) {
          const text = ed.getText();
          const json = ed.getJSON();
          if (text !== undefined) kbStore.updateDocContent(docId, text, json);
        }
        slashUpdateRef.current(ed);
      },
    },
    [collab.internalYdoc, collab.provider],
  );

  const attachments = useEditorAttachments({
    docId,
    token,
    editor,
    isEditorReadOnly,
    isLocked,
    onAttachmentsUploaded,
  });

  const slash = useEditorSlashMenu({
    editor,
    openAttachmentPicker: attachments.openAttachmentPicker,
  });
  slashKeyDownRef.current = slash.handleEditorSlashKeyDown;
  slashUpdateRef.current = slash.handleEditorSlashUpdate;

  const codeHover = useCodeBlockHover(canvasScrollRef);

  const comments = useInlineComments({
    docId,
    workspaceId: rosterWorkspaceId,
    actorId: myUserId,
    token,
    editor,
    isEditorReadOnly,
    canEditContent: canSwitchReadMode,
    canComment,
    effectivePermission: effectivePerm,
    onOpenCommentsInspector: () => {
      if (isFocusMode && !onInspectorDrawerChange) onToggleFocusMode?.();
      setActiveInspector('comments');
    },
  });

  const { documentComments, anchoredComments } = splitDocumentAndAnchoredComments(
    comments.docComments,
  );
  const [discussionFocus, setDiscussionFocus] = useState<DiscussionFocusRequest>();
  const activeCommentId = comments.activeComment?.id;
  const activeThread = activeCommentId ? comments.docComments.find(
    (item) => item.anchorMarkId === activeCommentId || item.id === activeCommentId,
  ) : undefined;
  const activeReplyText = useSyncExternalStore(
    comments.session.subscribe,
    () => activeThread ? comments.session.getSnapshot().replies[activeThread.id]?.text || '' : '',
    () => '',
  );
  const discussionBusy = useSyncExternalStore(
    comments.session.subscribe,
    () => Boolean(comments.session.getSnapshot().pending),
    () => false,
  );

  const reportedOpen = useRef<string>();
  useEffect(() => {
    if (!onDocumentOpened || !token || !currentUser.id || kbStore.getIsDemoMode()
      || !currentIdentity?.workspaceId || !collab.docEffectivePerm || collab.docEffectivePerm === DocPermission.NONE
      || !collab.hasSyncedBody || !collab.isSynced || !collab.isOnline || collab.openIssue
      || !editor || editor.isDestroyed) return;
    let isViewConnected = false;
    try {
      isViewConnected = Boolean(editor.view?.dom?.isConnected);
    } catch {
      return;
    }
    if (!isViewConnected) return;
    const key = JSON.stringify([currentUser.id, currentIdentity.workspaceId, docId]);
    if (reportedOpen.current === key) return;
    reportedOpen.current = key;
    onDocumentOpened({ workspaceId: currentIdentity.workspaceId, docId });
  }, [onDocumentOpened, token, currentUser.id, currentIdentity, docId, editor,
    collab.docEffectivePerm, collab.hasSyncedBody, collab.isSynced, collab.isOnline, collab.openIssue]);

  const saveTemplate = useSaveAsTemplate({
    docId,
    title,
    localTitle: meta.localTitle,
    docEmoji: meta.docEmoji,
    myUserId,
    creatorName: currentUser.name,
    getContentAst: () =>
      editor?.getJSON() || kbStore.getDocContentAst(docId) || { type: 'doc', content: [] },
  });

  const selectedCellTable = useEditorState({
    editor,
    selector: ({ editor: current }) => current?.isActive('table') ?? false,
  });

  useEffect(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') return;
    if (editor) {
      (window as any).__syncnoteEditor = editor;
    }
    return () => {
      if ((window as any).__syncnoteEditor === editor) {
        delete (window as any).__syncnoteEditor;
      }
    };
  }, [editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    let dom: HTMLElement | undefined;
    try {
      dom = editor.view?.dom;
    } catch {
      return;
    }
    if (!dom) return;
    let lastPreventedEnterAt = 0;

    // Prevent Chromium/CDP phantom `beforeinput (insertParagraph)` after ProseMirror
    // has already handled Enter in `keydown` (e.g. splitting a taskItem/listItem).
    const onKeyDownBubble = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && event.defaultPrevented && !editor.view.composing) {
        lastPreventedEnterAt = performance.now();
      }
    };
    const onBeforeInput = (event: InputEvent) => {
      if (
        event.inputType === 'insertParagraph' &&
        !editor.view.composing &&
        lastPreventedEnterAt > 0 &&
        performance.now() - lastPreventedEnterAt < 120
      ) {
        event.preventDefault();
        lastPreventedEnterAt = 0;
      }
    };

    dom.addEventListener('keydown', onKeyDownBubble);
    dom.addEventListener('beforeinput', onBeforeInput);
    return () => {
      dom.removeEventListener('keydown', onKeyDownBubble);
      dom.removeEventListener('beforeinput', onBeforeInput);
    };
  }, [editor]);

  useEffect(() => {
    if (editor) {
      editor.setEditable(!isEditorReadOnly);
      if (!editor.isDestroyed && editor.view) {
        editor.view.dispatch(editor.state.tr.setMeta('formula-editable-sync', true));
      }
      setCharCount(editor.state.doc.textContent.length);
    }
  }, [editor, isEditorReadOnly]);

  useEffect(() => {
    if (!editor) return;
    const syncEmptyFlag = () => {
      const { doc } = editor.state;
      setIsPlainEmptyParagraph(
        doc.childCount === 1 &&
          doc.firstChild?.type.name === 'paragraph' &&
          doc.firstChild.content.size === 0,
      );
    };
    syncEmptyFlag();
    editor.on('transaction', syncEmptyFlag);
    return () => {
      editor.off('transaction', syncEmptyFlag);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor || externalProvider || collab.provider) return;
    // The offline reader is separate. Injecting REST/Markdown content into a live
    // authenticated Y.Doc would transmit a second, unrelated root tree on reconnection.
    if (token) return;
    if (seededYdocsRef.current.has(collab.internalYdoc)) return;
    if (editor.state.doc.textContent.trim().length > 0) {
      seededYdocsRef.current.add(collab.internalYdoc);
      return;
    }
    const contentAst = kbStore.getDocContentAst(docId);
    const docNode = kbStore.findDoc(docId);
    const md = docNode?.contentMd?.trim();
    const validAst =
      contentAst &&
      contentAst.type === 'doc' &&
      Array.isArray(contentAst.content) &&
      contentAst.content.length > 0
        ? contentAst
        : null;
    if (!validAst && !md) return;
    seededYdocsRef.current.add(collab.internalYdoc);
    isHydratingRef.current = true;
    const wasEditable = editor.isEditable;
    try {
      if (!wasEditable) editor.setEditable(true, false);
      const initialContent = validAst ?? mdImporter.render(md!);
      editor.commands.setContent(initialContent, { emitUpdate: true });
      setCharCount(editor.state.doc.textContent.length);
    } catch {
      // Ignore malformed demo content fallback
    } finally {
      if (!wasEditable && !editor.isDestroyed) editor.setEditable(false, false);
      queueMicrotask(() => {
        isHydratingRef.current = false;
      });
    }
  }, [editor, docId, collab.internalYdoc, token, externalProvider, collab.provider]);

  useEffect(() => {
    if (!canSwitchReadMode) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'e'
      ) {
        if (
          lock.lockPopoverOpen ||
          saveTemplate.saveTemplateOpen ||
          document.querySelector('[role="dialog"]:not(#noter-left-sidebar)')
        ) {
          return;
        }
        event.preventDefault();
        changeReadMode(!isViewOnlyMode);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    canSwitchReadMode,
    changeReadMode,
    isViewOnlyMode,
    lock.lockPopoverOpen,
    saveTemplate.saveTemplateOpen,
  ]);

  const handleEditorClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const markEl = target.closest('.syncnote-comment-mark') as HTMLElement | null;
    if (markEl && comments.openCommentPopoverFromMark(markEl)) return;

    const calloutIconEl = target.closest('.callout-icon');
    if (calloutIconEl && editor && !isEditorReadOnly) {
      const calloutEl = calloutIconEl.closest('[data-type="callout"]');
      if (calloutEl) {
        const currentType = (calloutEl.getAttribute('data-callout-type') || 'info') as CalloutType;
        const typeCycle: Record<CalloutType, { nextType: CalloutType; nextIcon: string }> = {
          info: { nextType: 'success', nextIcon: '✅' },
          success: { nextType: 'warning', nextIcon: '⚠️' },
          warning: { nextType: 'danger', nextIcon: '🚨' },
          danger: { nextType: 'info', nextIcon: '💡' },
        };
        const next = typeCycle[currentType] || typeCycle.info;
        editor.chain().focus()
          .updateCalloutAttrs({ type: next.nextType, icon: next.nextIcon })
          .run();
      }
    }
  };

  if (
    collab.openIssue === 'unavailable' ||
    collab.openIssue === 'session' ||
    (collab.openIssue === 'retryable' && !collab.hasSyncedBody && !collab.offlineFallback)
  ) {
    return (
      <DocumentAccessFallback
        issue={collab.openIssue}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={onToggleSidebar}
        onRetry={collab.retryOpen}
        onNavigateHome={onNavigateHome}
      />
    );
  }

  if (!editor) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-[var(--nt-muted)]">
        <div className="flex items-center gap-2.5">
          <div className="w-4 h-4 border-2 border-[var(--nt-accent)] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-medium">载入协同创作空间...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="sn-editor-shell noter-workbench relative flex h-full flex-col bg-canvas select-text">
      {meta.watermarkEnabled && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 bg-repeat"
          style={{ backgroundImage: meta.watermarkDataUri }}
        />
      )}
      {collab.saveFailed && (
        <Banner
          variant="warning"
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-none border-x-0 border-t-0 px-4 py-2 text-sm"
        >
          <span>文档暂时无法保存到服务器，请保留此页面并检查服务状态。</span>
          {!isEditorReadOnly && collab.isConnected && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={collab.retryingSave}
              onClick={collab.retrySave}
              className="h-7 shrink-0 px-2.5 text-xs"
            >
              {collab.retryingSave ? '重试保存中…' : '重试保存'}
            </Button>
          )}
        </Banner>
      )}

      <EditorHeader
        docId={docId}
        workspaceId={workspaceId}
        docEmoji={meta.docEmoji}
        localTitle={meta.localTitle}
        workspaceName={workspaceName}
        breadcrumbs={breadcrumbs}
        isSidebarOpen={isSidebarOpen}
        isFocusMode={isFocusMode}
        isFullWidth={meta.isFullWidth}
        showFormattingBar={meta.showFormattingBar}
        isOutlineOpen={activeInspector === 'outline' && !isFocusMode}
        commentsOpen={activeInspector === 'comments' && !isFocusMode}
        commentCount={anchoredComments.filter((c) => !c.isResolved).length}
        readFirstEnabled={readFirstEnabled}
        onReadFirstPreferenceChange={
          !forceReadOnly && isAtLeastEdit(effectivePerm)
            ? (next) => {
                setReadFirstEnabled(next);
                setReadFirstPreference(next);
              }
            : undefined
        }
        resolvedTheme={resolvedTheme}
        isConnected={collab.isConnected}
        isSynced={collab.isSynced}
        isSaving={collab.isSaving}
        saveFailed={collab.saveFailed}
        hasProviderOrToken={Boolean(collab.provider || token)}
        activeUsers={collab.activeUsers}
        isLocked={isLocked}
        lockState={lock.lockState}
        canUnlock={canUnlock}
        canViewHistory={canViewHistory}
        isEditorReadOnly={isEditorReadOnly}
        canSwitchReadMode={canSwitchReadMode}
        isViewOnlyMode={isViewOnlyMode}
        onToggleViewOnlyMode={changeReadMode}
        isFavorite={isFavorite}
        lockPopoverOpen={lock.lockPopoverOpen}
        lockReasonInput={lock.lockReasonInput}
        lockReviewPreset={lock.lockReviewPreset}
        lockReviewDateInput={lock.lockReviewDateInput}
        onLockReasonChange={lock.setLockReasonInput}
        onLockReviewPresetChange={lock.setLockReviewPreset}
        onLockReviewDateChange={lock.setLockReviewDateInput}
        onToggleSidebar={onToggleSidebar}
        onNavigateHome={onNavigateHome}
        onSelectDoc={onSelectDoc}
        onOpenSearch={onOpenSearch}
        onToggleLockPopover={lock.toggleLockPopover}
        onLockConfirm={lock.handleLockConfirm}
        onCloseLockPopover={lock.closeLockPopover}
        isLockSubmitting={lock.isLockSubmitting}
        onUnlock={() => void lock.handleUnlock()}
        canSaveAsTemplate={canSaveAsTemplate}
        onOpenSaveAsTemplate={saveTemplate.openSaveAsTemplate}
        canDuplicate={canCreateInWorkspace && !forceReadOnly && isAtLeastEdit(effectivePerm)}
        onDuplicateDoc={
          onDuplicateDoc
            ? () => {
                if (editor) kbStore.updateDocContent(docId, editor.getText(), editor.getJSON());
                onDuplicateDoc();
              }
            : undefined
        }
        onOpenShare={onOpenShare}
        onCopyPageLink={() => void handleCopyPageLink()}
        onOpenVersions={onOpenVersions ? () => onOpenVersions() : undefined}
        shareAvailabilityNote={shareAvailabilityNote}
        onToggleFavorite={onToggleFavorite}
        onToggleFormattingBar={meta.toggleFormattingBar}
        onToggleFullWidth={meta.toggleFullWidth}
        onToggleFocusMode={onToggleFocusMode}
        onToggleOutline={toggleOutline}
        onOpenComments={canComment && (token || localDiscussion) ? toggleDiscussion : undefined}
        discussionAvailable={canComment && Boolean(token) && collab.isOnline && comments.commentSync === 'idle'}
        localDiscussion={localDiscussion}
        onDiscussSelection={
          canComment && !isEditorReadOnly ? comments.openSelectionDiscussion : undefined
        }
        onExport={onExport}
        onOpenAttachments={kbStore.getIsDemoMode() ? undefined : onOpenAttachments}
        onTriggerImportMarkdown={attachments.triggerImportMarkdown}
      />

      {(collab.draftNotice.pending ||
        collab.draftNotice.separate?.length ||
        collab.draftNotice.unavailable) ? (
        <div className="noter-draft-notice print:hidden" role="status">
          {collab.draftNotice.pending && (
            <div>
              <span>本机有尚未保存的编辑。切换到编辑模式可恢复。</span>
              {canSwitchReadMode && (
                <Button size="sm" variant="outline" onClick={() => changeReadMode(false)}>
                  恢复本机编辑
                </Button>
              )}
            </div>
          )}
          {collab.draftNotice.separate?.length ? (
            <div>
              <span>旧缓存无法确认与当前版本同源，未合并。数据仍保留在本机。</span>
              {collab.draftNotice.separate.map((update, index) => (
                <Button
                  key={index}
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const url = URL.createObjectURL(
                      new Blob([Uint8Array.from(update).buffer], {
                        type: 'application/octet-stream',
                      }),
                    );
                    const link = document.createElement('a');
                    link.download = `noter-local-recovery-${index + 1}.yjs`;
                    link.href = url;
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  }}
                >
                  导出旧缓存{collab.draftNotice.separate!.length > 1 ? ` ${index + 1}` : ''}
                </Button>
              ))}
            </div>
          ) : null}
          {collab.draftNotice.unavailable && (
            <p>暂无法确认本地草稿备份。继续编辑时，请等待服务器提示已同步再离开。</p>
          )}
        </div>
      ) : null}

      {token && (!collab.isOnline || !collab.isConnected || collab.openIssue === 'retryable') && (
        <div
          role="status"
          className="print:hidden flex flex-wrap items-center gap-2 border-b border-line bg-subtle px-4 py-2 text-xs text-ink-muted"
        >
          <span>
            {!collab.isOnline
              ? '网络已断开，文稿暂时只读。'
              : collab.openIssue
                ? '协作连接中断，已打开的正文保留在当前页面。'
                : '正在连接协作服务…'}
          </span>
          {collab.openIssue === 'retryable' && (
            <Button variant="ghost" size="sm" onClick={collab.retryOpen}>
              重试连接
            </Button>
          )}
        </div>
      )}

      <div className="sn-editor-workspace flex-1 flex min-h-0 overflow-hidden relative">
        <div
          ref={canvasScrollRef}
          className="noter-editor-scroll relative overflow-y-auto"
          data-formatting-toolbar={showDocumentFormatting || undefined}
        >
          <BlockDragHandle
            editor={editor}
            scrollContainerRef={canvasScrollRef}
            readOnly={isEditorReadOnly}
            onInsertBlockAfter={(blockIndex, anchorRect) => {
              const ranges = getTopLevelBlockRanges(editor.state.doc);
              const block = ranges[blockIndex];
              if (!block) return;
              slash.openInsertMenu(anchorRect, block.pos + block.node.nodeSize);
            }}
          />
          {attachments.isUploadingAttachment && (
            <div
              role="status"
              className="bg-[var(--nt-accent-soft)] border-b border-[var(--nt-accent-border)] px-8 py-2 text-xs text-[var(--nt-ink)] flex items-center gap-2"
            >
              <div className="w-3.5 h-3.5 border-2 border-[var(--nt-accent)] border-t-transparent rounded-full animate-spin" />
              <span>正在上传附件…</span>
            </div>
          )}
          {attachments.uploadError && (
            <div className="bg-[var(--nt-accent-soft)] border-b border-[var(--nt-accent-border)] px-8 py-2 text-xs text-[var(--nt-accent)] flex items-center justify-between">
              <span role="alert">附件上传提示：{attachments.uploadError}</span>
              <button
                type="button"
                onClick={() => attachments.setUploadError(null)}
                aria-label="关闭附件上传提示"
                className="font-bold px-1 hover:opacity-75"
              >
                ×
              </button>
            </div>
          )}

          <div className="sn-editor-canvas noter-editor-canvas" data-wide={meta.isFullWidth}>
            {meta.coverGradient && (
              <div className="cover-stage noter-doc-cover print:hidden" aria-hidden="true">
                <CoverPlateArt coverValue={meta.coverGradient} isDark={resolvedTheme === 'dark'} />
              </div>
            )}
            <DocumentMetaBar
              docEmoji={meta.docEmoji}
              coverGradient={meta.coverGradient}
              localTitle={meta.localTitle}
              isEditorReadOnly={isEditorReadOnly}
              canEdit={canSwitchReadMode}
              charCount={charCount}
              isConnected={collab.isConnected}
              isSynced={collab.isSynced}
              knowledgeContentChanging={collab.reviewContentPending}
              knowledgeContentConnecting={Boolean(
                token && (!collab.isSynced || !collab.isConnected || !collab.isOnline),
              )}
              knowledgeSnapshotKey={kbStore.getVersions(docId)[0]?.id ?? ''}
              canSaveReviewSnapshot={Boolean(token && canSwitchReadMode)}
              knowledgePersistenceEpoch={collab.reviewPersistenceEpoch}
              lockState={lock.lockState}
              canUnlock={canUnlock}
              reviewAt={meta.docReviewAt}
              workspaceTags={meta.workspaceTags}
              attachedTagIds={meta.attachedTagIds}
              ownerName={docCreatorName}
              workspaceId={rosterWorkspaceId}
              isRestricted={meta.isRestrictedDoc}
              canViewHistory={canViewHistory}
              onOpenAttachments={onOpenAttachments}
              onOpenVersions={onOpenVersions ? () => onOpenVersions() : undefined}
              onUpdateReviewAt={(nextReviewAt) => {
                meta.setDocReviewAt(nextReviewAt);
                kbStore.updateDocMeta(docId, { reviewAt: nextReviewAt });
              }}
              onSelectEmoji={meta.handleEmojiSelect}
              onSelectCover={meta.handleCoverSelect}
              onTitleChange={meta.handleTitleChange}
              onTitleFocus={meta.handleTitleFocus}
              onTitleBlur={meta.handleTitleBlur}
              onTitleEnter={() => editor?.commands.focus()}
              titleTextareaRef={meta.titleTextareaRef}
              onAttachTag={(tagId) => kbStore.attachTag(docId, tagId)}
              onCreateTag={(name, color) => kbStore.createDocumentTag(docId, name, color)}
              onDetachTag={(tagId) => kbStore.detachTag(docId, tagId)}
              onUnlock={() => void lock.handleUnlock()}
            />

            {showDocumentFormatting && (
              <FormattingToolbar
                editor={editor}
                isUploadingAttachment={attachments.isUploadingAttachment}
                onTriggerAttachmentUpload={attachments.openAttachmentPicker}
                onOpenTablePicker={(anchor) => slash.openInsertMenu(anchor, null, true)}
                tablePickerOpen={slash.showSlashMenu && slash.tablePickerOnly}
              />
            )}

            <div
              className={`relative pb-4 ${isEditorReadOnly ? 'noter-reader-content' : 'min-h-[220px]'}`}
              onMouseMove={codeHover.handleEditorMouseMove}
              onClick={handleEditorClick}
              onPasteCapture={attachments.handlePasteCapture}
              onDragOverCapture={attachments.handleDragOverCapture}
              onDropCapture={attachments.handleDropCapture}
            >
              {!isEditorReadOnly && isPlainEmptyParagraph && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-[0.45rem] select-none text-[15.5px] leading-[1.82] text-ink-subtle"
                >
                  输入正文，或键入 / 插入内容
                </span>
              )}
              {selectedCellTable && !isEditorReadOnly && (
                <div role="toolbar" aria-label="调整基础表格" className="sn-table-tools">
                  <span>表格</span>
                  <button type="button" onClick={() => editor.chain().focus().addRowAfter().run()}>加行</button>
                  <button type="button" onClick={() => editor.chain().focus().addColumnAfter().run()}>加列</button>
                  <button type="button" disabled={!editor.can().deleteRow()} onClick={() => editor.chain().focus().deleteRow().run()}>删行</button>
                  <button type="button" disabled={!editor.can().deleteColumn()} onClick={() => editor.chain().focus().deleteColumn().run()}>删列</button>
                  <button type="button" onClick={() => editor.chain().focus().toggleHeaderRow().run()}>切换表头</button>
                  <span className="hidden sm:inline">拖动列边缘可调整列宽</span>
                </div>
              )}
              <h1 className="hidden print:block">{meta.localTitle || title}</h1>
              {collab.offlineFallback ? (
                <div className="noter-print-body">
                  <ReadOnlyDocument ast={collab.offlineFallback} />
                </div>
              ) : token && !collab.hasSyncedBody && !collab.isSynced ? (
                <p className="py-3 text-sm text-ink-muted" role="status">
                  {collab.isOnline ? '正在同步正文…' : '本机没有可显示的离线正文。'}
                </p>
              ) : (
                <EditorContent editor={editor} className="noter-print-body" />
              )}
              {!isEditorReadOnly && (
                <button
                  type="button"
                  className="mt-3 inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs text-ink-muted hover:bg-hover hover:text-ink"
                  aria-haspopup="menu"
                  onClick={(event) => {
                    const last = editor.state.doc.lastChild;
                    const end = editor.state.doc.content.size;
                    if (last?.type.name === 'paragraph' && last.content.size === 0) {
                      editor.commands.setTextSelection(Math.max(1, end - 1));
                    }
                    slash.openInsertMenu(
                      event.currentTarget,
                      last?.type.name === 'paragraph' && last.content.size === 0 ? null : end,
                    );
                  }}
                >
                  <Plus size={14} /> 插入内容
                </button>
              )}
            </div>

            <SubpageGallery
              docId={docId}
              visibleSubpages={scopedNavigation?.children}
              onSelectDoc={onSelectDoc}
              onCreateSubpage={onCreateSubpage}
              onOpenTemplates={canCreateSubpages && onOpenTemplates ? () => onOpenTemplates(docId) : undefined}
              canCreateSubpages={canCreateSubpages}
            />

            <RelatedTagDocs
              docId={docId}
              directory={visibleDirectory}
              onSelectDoc={onSelectDoc}
              onOpenTopology={onOpenTopology}
            />

            {(adjacentDocs.prev || adjacentDocs.next) && onSelectDoc && (
              <nav
                aria-label="章节翻页"
                className="mt-8 grid select-none grid-cols-1 gap-3 border-t border-line pt-5 sm:grid-cols-2"
              >
                {adjacentDocs.prev ? (
                  <button
                    type="button"
                    onClick={() => onSelectDoc(adjacentDocs.prev!.id)}
                    className="group flex items-center gap-2.5 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-left transition-colors hover:border-accent-border hover:bg-hover"
                  >
                    <ChevronLeft size={15} className="shrink-0 text-ink-subtle transition-transform group-hover:-translate-x-0.5 group-hover:text-accent" />
                    <span className="min-w-0">
                      <span className="block text-[10.5px] text-ink-subtle">上一章节</span>
                      <strong className="block truncate text-xs font-medium text-ink">
                        {adjacentDocs.prev.title || '无标题知识页'}
                      </strong>
                    </span>
                  </button>
                ) : (
                  <div className="hidden sm:block" aria-hidden="true" />
                )}

                {adjacentDocs.next && (
                  <button
                    type="button"
                    onClick={() => onSelectDoc(adjacentDocs.next!.id)}
                    className="group flex items-center justify-end gap-2.5 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-right transition-colors hover:border-accent-border hover:bg-hover"
                  >
                    <span className="min-w-0">
                      <span className="block text-[10.5px] text-ink-subtle">下一章节</span>
                      <strong className="block truncate text-xs font-medium text-ink">
                        {adjacentDocs.next.title || '无标题知识页'}
                      </strong>
                    </span>
                    <ChevronRight size={15} className="shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
                  </button>
                )}
              </nav>
            )}

            {(canComment || documentComments.length > 0) && (
              <DocumentQASection
                docId={docId}
                comments={documentComments}
                effectivePermission={effectivePerm}
                currentUserId={myUserId}
                isLocked={isLocked}
                canComment={canComment}
                session={comments.session}
                localDiscussion={localDiscussion}
                onPublish={comments.publish}
                onAddReply={comments.reply}
                onToggleResolve={comments.toggleResolved}
                onDeleteComment={comments.remove}
                hasLiveAnchor={comments.hasLiveAnchor}
                onJumpToAnchor={comments.scrollToCommentAnchor}
                commentSync={comments.commentSync}
                onRefresh={comments.refreshComments}
                focusRequest={discussionFocus}
              />
            )}
          </div>
        </div>

        <DocumentOutline
          directoryNavigation={scopedNavigation}
          editor={editor}
          isOpen={isOutlineOpen && !isFocusMode}
          docId={docId}
          docTitle={meta.localTitle || title}
          isLocked={isLocked}
          canEdit={!isEditorReadOnly}
          canCreateSubpages={canCreateSubpages}
          canCreateSnapshot={token ? canSwitchReadMode : !isEditorReadOnly}
          canComment={canComment}
          effectivePermission={effectivePerm}
          currentUserId={myUserId}
          canViewHistory={canViewHistory}
          onPanelFocus={onInspectorFocus}
          onOpenShare={canViewHistory ? onOpenShare : undefined}
          shareAvailabilityNote={shareAvailabilityNote}
          activeTab={inspectorTab}
          onTabChange={setActiveInspector}
          watermarkEnabled={meta.watermarkEnabled}
          onToggleWatermark={meta.setWatermarkEnabled}
          onExportMarkdown={() => onExport?.('markdown')}
          discussion={comments}
          localDiscussion={localDiscussion}
          onViewDiscussion={setDiscussionFocus}
          onSelectDoc={onSelectDoc}
          onCreateSubpage={canCreateSubpages ? onCreateSubpage : undefined}
          onNavigateHome={onNavigateHome}
          onOpenVersionSheet={(verId, showDiff, create) =>
            onOpenVersions?.(verId, showDiff, create)
          }
          showPageOutline={false}
          onOpen={toggleOutline}
          onClose={() => {
            setActiveInspector(null);
            onDismissRequestedInspectorTab?.();
          }}
          scrollContainerRef={canvasScrollRef}
        />
      </div>

      <EditorStatusBar
        charCount={charCount}
        isLocked={isLocked}
        isEditorReadOnly={isEditorReadOnly}
        showFormattingBar={meta.showFormattingBar}
        isFullWidth={meta.isFullWidth}
        isFocusMode={isFocusMode}
        onToggleFormattingBar={meta.toggleFormattingBar}
        onToggleFullWidth={meta.toggleFullWidth}
        onToggleFocusMode={onToggleFocusMode}
        onCopyPageLink={() => void handleCopyPageLink()}
      />

      {slash.showSlashMenu && slash.slashMenuPos && !isEditorReadOnly && (
        <SlashMenu
          commands={
            slash.tablePickerOnly
              ? (slash.slashCommands.find((command) => command.id === 'table')?.children ?? [])
              : slash.filteredSlashCommands
          }
          selectedIndex={slash.selectedSlashIndex}
          activeSubIndex={slash.subSlashIndex}
          position={slash.slashMenuPos}
          query={slash.slashQuery}
          onSelect={slash.executeSlashCommand}
          onDismiss={slash.dismissSlashMenu}
          title={slash.tablePickerOnly ? '基础表格尺寸' : undefined}
          onHoverIndex={slash.setSelectedSlashIndex}
          onHoverSubIndex={slash.setSubSlashIndex}
        />
      )}

      <BubbleToolbar
        editor={editor}
        readOnly={isEditorReadOnly}
        onStartInlineComment={(e) => {
          e.preventDefault();
          e.stopPropagation();
          comments.openSelectionDiscussion();
        }}
      />

      <CodeBlockCopyOverlay
        hoveredCodePre={codeHover.hoveredCodePre}
        copiedCodeSuccess={codeHover.copiedCodeSuccess}
        onCopy={() => void codeHover.handleCopyHoveredCode()}
      />

      <input type="file" ref={attachments.fileInputRef} multiple className="hidden" onChange={attachments.handleFileInputChange} />
      <input type="file" ref={attachments.mdImportInputRef} accept=".md,.markdown,text/markdown" className="hidden" onChange={attachments.handleImportMarkdown} />

      {comments.activeComment &&
        (() => {
          const activeComment = activeThread;
          const isActiveAuthor = Boolean(
            myUserId && activeComment?.authorId && activeComment.authorId === myUserId,
          );
          const allowResolveActive = canResolveComment(effectivePerm, isActiveAuthor, false);
          const allowDeleteActive = isAtLeastEdit(effectivePerm) || isActiveAuthor;
          return (
            <InlineCommentThreadCard
              cardRef={comments.commentThreadCardRef}
              position={comments.activeComment.position}
              comment={activeComment}
              isEditorReadOnly={isEditorReadOnly}
              canComment={canComment}
              canResolve={allowResolveActive}
              canDelete={allowDeleteActive}
              replyText={activeReplyText}
              busy={discussionBusy}
              onChangeReplyText={(text) => { if (activeComment) comments.session.changeReply(activeComment.id, text); }}
              onAddReply={(commentId) => void comments.reply(commentId)}
              onToggleResolve={(commentId) => void comments.toggleResolved(commentId)}
              onDelete={(commentId, anchorMarkId) =>
                void comments.remove(commentId, anchorMarkId)
              }
              onClose={comments.closeActiveComment}
            />
          );
        })()}

      <SaveTemplateDialog
        open={saveTemplate.saveTemplateOpen}
        savingTemplate={saveTemplate.savingTemplate}
        templateTitle={saveTemplate.templateTitle}
        templateCategory={saveTemplate.templateCategory}
        templateDescription={saveTemplate.templateDescription}
        saveTemplateError={saveTemplate.saveTemplateError}
        onOpenChange={saveTemplate.setSaveTemplateOpen}
        onTitleChange={saveTemplate.setTemplateTitle}
        onCategoryChange={saveTemplate.setTemplateCategory}
        onDescriptionChange={saveTemplate.setTemplateDescription}
        onSubmit={saveTemplate.handleSaveAsTemplateSubmit}
      />
    </div>
  );
};
