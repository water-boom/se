import './documentWorkbench.css';
import { useCollaborationState } from './useCollaborationState';
import { classifyDraft, readLegacyDraft } from './collabDraft';
import { ReadOnlyDocument } from './ReadOnlyDocument';
import { documentOpenIssueForStatus, documentOpenIssueForCollaboration, type DocumentOpenIssue } from './documentEntryState';
import { resolveDocumentCreatorName } from './documentProvenance';
import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useEditor, useEditorState, EditorContent } from '@tiptap/react';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { IndexeddbPersistence } from 'y-indexeddb';
import MarkdownIt from 'markdown-it';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { AlertCircle, ShieldAlert, PanelLeftOpen, Code, Plus, ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import {
  CommentDto,
  DocPermission,
  UserRole,
  WorkspaceTemplateDto,
  canResolveComment,
  canViewHistoryOrAudit,
  isAtLeastEdit,
  isDocAdmin,
  normalizeDocPermission,
} from '@syncnote/shared';
import { kbStore, ExtendedDocNode, LockState, BreadcrumbItem, TagItem } from '../../services/knowledgeBaseStore';
import { apiClient, ApiRequestError } from '../../services/apiClient';
import { CalloutType } from './extensions/CalloutExtension';
import { buildContentExtensions } from './extensions';
import { DocumentOutline, InspectorTab } from '../Outline/DocumentOutline';
import { markdownToHtml } from './markdownToHtml';
import { DocumentMetaBar, computeReviewAtAfterDays, dateInputToReviewAtIso } from './DocumentMetaBar';
import { SubpageGallery } from './SubpageGallery';
import { RelatedTagDocs } from './RelatedTagDocs';
import { SlashMenu, type SlashAnchor, type SlashCommandItem } from './SlashMenu';
import { BubbleToolbar } from './BubbleToolbar';
import { BlockDragHandle } from './BlockDragHandle';
import { getTopLevelBlockRanges } from './blockReorder';
import { EditorHeader, type LockReviewPreset } from './EditorHeader';
import { FormattingToolbar } from './FormattingToolbar';
import { InlineCommentThreadCard } from './InlineCommentPopover';
import { DocumentQASection } from './DocumentQASection';
import { buildSlashCommands, flattenSlashCommands } from './slashCommands';
import { useTheme } from '../../stores/themeStore';
import { CoverPlateArt, COVER_PLATE_OPTIONS } from './coverPlates';
import { copyTextToClipboard } from '../../lib/clipboard';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { resolveCollabWsUrl } from '../../config/endpoints';
import { Dialog, DialogContent, DialogDescription, DialogTitle, Button, Input } from '../ui';

export { markdownToHtml };
export type { SlashCommandItem };

export const READ_FIRST_STORAGE_KEY = 'noter_read_first_mode';
export const SHOW_TOOLBAR_STORAGE_KEY = 'noter_show_toolbar';
export const OFFLINE_TEMPLATES_STORAGE_KEY = 'noter_offline_templates';
export const SAVE_TEMPLATE_CATEGORIES = [
  '团队规范',
  '技术方案',
  '产品需求',
  '事故复盘',
  '会议纪要',
  '其他',
] as const;

export function getShowToolbarPreference(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return true;
    const raw = window.localStorage.getItem(SHOW_TOOLBAR_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setShowToolbarPreference(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SHOW_TOOLBAR_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function getReadFirstPreference(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return true;
    const raw = window.localStorage.getItem(READ_FIRST_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setReadFirstPreference(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(READ_FIRST_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors in restricted environments
  }
}

const PROVIDER_RETRY_DELAY_MS = 2000;
const COPY_FEEDBACK_DURATION_MS = 1500;
const LOCAL_DRAFT_CHECK_TIMEOUT_MS = 2500;
const LOCAL_AUTHORITY_KEY = 'noter-authority-vector';
const LOCAL_DRAFT_REPLAY = Symbol('noter-local-draft-replay');

interface DraftNotice {
  pending?: boolean;
  unavailable?: boolean;
  separate?: Uint8Array[];
}
const mdImporter = new MarkdownIt({ html: false, breaks: true });

export interface CollabUser {
  id?: string;
  name: string;
  color: string;
  avatar?: string;
}

export interface CollabEditorProps {
  docId: string;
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
  onOpenVersions?: (versionId?: string | null, showDiff?: boolean) => void;
  onOpenComments?: () => void;
  onOpenAudit?: () => void;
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
}

const defaultWsUrl = resolveCollabWsUrl();

export const CollabEditor: React.FC<CollabEditorProps> = ({
  docId,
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
  onOpenVersions,
  onOpenComments,
  onOpenAudit,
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
}) => {
  const [internalYdoc, setInternalYdoc] = useState(() => externalDoc || new Y.Doc());
  const [serverReadOnly, setServerReadOnly] = useState(false);
  const [docEffectivePerm, setDocEffectivePerm] = useState<DocPermission | null>(null);
  const resumeDraft = useRef<(() => void) | undefined>();
  const [draftNotice, setDraftNotice] = useState<DraftNotice>({});
  const [draftChecked, setDraftChecked] = useState(false);
  const [hasSyncedBody, setHasSyncedBody] = useState(false);
  const [openIssue, setOpenIssue] = useState<DocumentOpenIssue | null>(null);
  const [openAttempt, setOpenAttempt] = useState(0);
  const connectionBinding = useRef<{ doc: Y.Doc; revision: string; actor?: string }>();
  const accessLostCallback = useRef(onDocumentAccessLost);
  accessLostCallback.current = onDocumentAccessLost;
  const [activeUsers, setActiveUsers] = useState<CollabUser[]>([]);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isSynced, setIsSynced] = useState<boolean>(false);
  const { isOnline, isSaving, setIsSaving, saveFailed, setSaveFailed, savedSnapshot } =
    useCollaborationState(internalYdoc);
  // Initial server/draft hydration is not a new edit awaiting persistence.
  const [reviewContentPending, setReviewContentPending] = useState(false);
  const [reviewPersistenceEpoch, bumpReviewPersistenceEpoch] = useState(0);
  const wasCollaborationSynced = useRef(false);
  wasCollaborationSynced.current = isSynced;
  useEffect(() => {
    setReviewContentPending(false);
    const trackLiveUpdate = () => {
      if (!wasCollaborationSynced.current) return;
      const acknowledged = savedSnapshot.current;
      setReviewContentPending(!acknowledged || !Y.equalSnapshots(Y.snapshot(internalYdoc), acknowledged));
    };
    internalYdoc.on('update', trackLiveUpdate);
    return () => internalYdoc.off('update', trackLiveUpdate);
  }, [internalYdoc, savedSnapshot]);

  const [localTitle, setLocalTitle] = useState(title);
  const titleFocused = useRef(false);
  const titleTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [docEmoji, setDocEmoji] = useState('📄');
  const [coverGradient, setCoverGradient] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>(() =>
    kbStore.getBreadcrumbTrail(docId),
  );
  const [workspaceTags, setWorkspaceTags] = useState<TagItem[]>(() => kbStore.getTags());
  const [attachedTagIds, setAttachedTagIds] = useState<string[]>(
    () => kbStore.findDoc(docId)?.tags || [],
  );
  const [isRestrictedDoc, setIsRestrictedDoc] = useState<boolean>(
    () => Boolean(kbStore.findDoc(docId)?.isRestricted),
  );
  const [adjacentDocs, setAdjacentDocs] = useState<{
    prev: ExtendedDocNode | null;
    next: ExtendedDocNode | null;
  }>(() => kbStore.getAdjacentDocs(docId));
  const [readFirstEnabled, setReadFirstEnabled] = useState<boolean>(() =>
    getReadFirstPreference(),
  );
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

  const [documentIdentity, setDocumentIdentity] = useState<{ docId: string; workspaceId: string; creatorId: string | null }>();
  const currentIdentity = documentIdentity?.docId === docId ? documentIdentity : undefined;
  const cachedDocument = kbStore.findDoc(docId);
  const rosterWorkspaceId = currentIdentity?.workspaceId || cachedDocument?.workspaceId || workspaceId;
  const docCreatorName = rosterWorkspaceId
    ? resolveDocumentCreatorName(
        currentIdentity ? currentIdentity.creatorId : cachedDocument?.createdBy,
        kbStore.getMembers(rosterWorkspaceId),
      )
    : undefined;

  const [docReviewAt, setDocReviewAt] = useState<string | null>(
    () => kbStore.findDoc(docId)?.reviewAt ?? kbStore.getLockState(docId).reviewAt ?? null,
  );

  useEffect(() => {
    const syncStore = () => {
      const currentNode = kbStore.findDoc(docId);
      setBreadcrumbs(kbStore.getBreadcrumbTrail(docId));
      setWorkspaceTags([...kbStore.getTags()]);
      setAttachedTagIds([...(currentNode?.tags || [])]);
      setIsRestrictedDoc(Boolean(currentNode?.isRestricted));
      setAdjacentDocs(kbStore.getAdjacentDocs(docId));
      setDocReviewAt(currentNode?.reviewAt ?? kbStore.getLockState(docId).reviewAt ?? null);
    };
    syncStore();
    return kbStore.subscribe(syncStore);
  }, [docId]);

  const [lockState, setLockState] = useState<LockState>(() => kbStore.getLockState(docId));
  const [lockReasonInput, setLockReasonInput] = useState('');
  const [lockReviewPreset, setLockReviewPreset] = useState<LockReviewPreset>('none');
  const [lockReviewDateInput, setLockReviewDateInput] = useState('');
  const [lockPopoverOpen, setLockPopoverOpen] = useState(false);

  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [templateTitle, setTemplateTitle] = useState('');
  const [templateCategory, setTemplateCategory] = useState<string>(SAVE_TEMPLATE_CATEGORIES[0]);
  const [templateDescription, setTemplateDescription] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [saveTemplateError, setSaveTemplateError] = useState('');

  const [showSlashMenu, setShowSlashMenu] = useState(false);
  const [slashMenuPos, setSlashMenuPos] = useState<SlashAnchor | null>(null);
  const [manualInsertPos, setManualInsertPos] = useState<number | null>(null);
  const [tablePickerOnly, setTablePickerOnly] = useState(false);
  const [slashQuery, setSlashQuery] = useState('');
  const [slashStartPos, setSlashStartPos] = useState<number | null>(null);
  const [selectedSlashIndex, setSelectedSlashIndex] = useState(0);
  const [subSlashIndex, setSubSlashIndex] = useState<number | null>(null);
  const [isPlainEmptyParagraph, setIsPlainEmptyParagraph] = useState(true);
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
    if (onOpenComments && onInspectorDrawerChange) { onOpenComments(); return; }
    setActiveInspector(activeInspector === 'comments' ? null : 'comments');
  };
  const toggleOutline = () => {
    if (isFocusMode) onToggleFocusMode?.();
    setActiveInspector(activeInspector === 'outline' && !isFocusMode ? null : 'outline');
  };

  useEffect(() => {
    if (requestedInspectorTab && inspectorDrawer === undefined) setStandaloneInspector(requestedInspectorTab);
  }, [requestedInspectorTab, inspectorDrawer]);
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const canvasScrollRef = useRef<HTMLDivElement>(null);

  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const uploadInFlight = useRef(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mdImportInputRef = useRef<HTMLInputElement>(null);

  const [hoveredCodePre, setHoveredCodePre] = useState<{
    pre: HTMLPreElement;
    top: number;
    right: number;
    code: string;
  } | null>(null);
  const [copiedCodeSuccess, setCopiedCodeSuccess] = useState(false);

  const dismissSlashMenu = useCallback(() => {
    setShowSlashMenu(false);
    setSlashQuery('');
    setSlashStartPos(null);
    setManualInsertPos(null);
    setTablePickerOnly(false);
    setSubSlashIndex(null);
  }, []);

  useEffect(() => {
    const scroller = canvasScrollRef.current;
    if (!hoveredCodePre || !scroller) return;
    const syncRect = () => {
      const pre = hoveredCodePre.pre;
      if (!pre.isConnected) {
        setHoveredCodePre(null);
        return;
      }
      const rect = pre.getBoundingClientRect();
      if (rect.bottom < 80 || rect.top > window.innerHeight - 24) {
        setHoveredCodePre(null);
        return;
      }
      setHoveredCodePre((prev) =>
        prev && prev.pre === pre
          ? {
              ...prev,
              top: Math.max(60, rect.top + 8),
              right: Math.max(12, window.innerWidth - rect.right + 8),
            }
          : prev,
      );
    };
    scroller.addEventListener('scroll', syncRect, { passive: true });
    window.addEventListener('resize', syncRect, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', syncRect);
      window.removeEventListener('resize', syncRect);
    };
  }, [hoveredCodePre?.pre]);

  const [selectedCommentRange, setSelectedCommentRange] = useState<{
    from: number;
    to: number;
    text: string;
  } | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [activeCommentPos, setActiveCommentPos] = useState<{ top: number; left: number } | null>(null);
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
    const syncDocState = () => {
      const docNode = kbStore.findDoc(docId);
      if (docNode) {
        setDocEmoji(docNode.icon || '📄');
        setCoverGradient(docNode.cover || null);
        if (docNode.title && !titleFocused.current) {
          setLocalTitle(docNode.title);
        }
      } else {
        setDocEmoji('📄');
        setCoverGradient(null);
      }
    };
    syncDocState();
    return kbStore.subscribe(syncDocState);
  }, [docId]);

  useEffect(() => {
    if (!titleFocused.current) setLocalTitle(title);
  }, [title]);

  useEffect(() => {
    if (typeof CSS !== 'undefined' && CSS.supports && CSS.supports('field-sizing', 'content')) return;
    if (titleTextareaRef.current) {
      titleTextareaRef.current.style.height = 'auto';
      titleTextareaRef.current.style.height = `${titleTextareaRef.current.scrollHeight}px`;
    }
  }, [localTitle]);

  const myUserId = currentUser.id || apiClient.getCurrentUser()?.id || 'user-current';
  const effectivePerm =
    docEffectivePerm ||
    kbStore.getDocEffectivePermission(docId);
  const canViewHistory = canViewHistoryOrAudit(effectivePerm, false);
  const canComment = effectivePerm !== DocPermission.NONE;

  const isLocked = Boolean(lockState.isLocked);
  const isLockedByMe =
    isLocked &&
    (lockState.lockedBy === myUserId ||
      lockState.lockedBy === 'user-current' ||
      (apiClient.getCurrentUser()?.id && lockState.lockedBy === apiClient.getCurrentUser()?.id));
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
    !serverReadOnly &&
    isAtLeastEdit(effectivePerm) &&
    !isLocked &&
    (token ? isSynced && draftChecked && isOnline : true);
  const changeReadMode = (nextReadOnly: boolean) => {
    if (!nextReadOnly && !canSwitchReadMode) return;
    if (!nextReadOnly) resumeDraft.current?.();
    setIsViewOnlyMode(nextReadOnly);
  };

  // 定稿治理锁、权限受限或主动开启阅读模式时进入只读态
  const isEditorReadOnly =
    forceReadOnly ||
    serverReadOnly ||
    !isAtLeastEdit(effectivePerm) ||
    isLocked ||
    isViewOnlyMode ||
    (token ? !isSynced || !isOnline || !draftChecked : false);

  // A per-document ACL can unlock editing even for a workspace viewer. It does
  // not grant the workspace capability of creating a document underneath it.
  const canCreateInWorkspace = canCreateDocuments && currentUserRole !== UserRole.VIEWER;
  const canCreateSubpages = canCreateInWorkspace && !isEditorReadOnly;

  const isEditorReadOnlyRef = useRef(isEditorReadOnly);
  isEditorReadOnlyRef.current = isEditorReadOnly;

  useEffect(() => {
    const ymeta = internalYdoc.getMap('metadata');
    const yIcon = ymeta.get('icon') as string | undefined;
    const yCover = ymeta.get('cover') as string | undefined | null;
    const yTitle = ymeta.get('title') as string | undefined;

    if (yIcon) {
      setDocEmoji(yIcon);
      kbStore.applyRemoteDocMeta(docId, { icon: yIcon });
    } else if (!isEditorReadOnlyRef.current) {
      const docNode = kbStore.findDoc(docId);
      if (docNode?.icon) ymeta.set('icon', docNode.icon);
    }

    if (yCover !== undefined) {
      setCoverGradient(yCover);
      kbStore.applyRemoteDocMeta(docId, { cover: yCover });
    } else if (!isEditorReadOnlyRef.current) {
      const docNode = kbStore.findDoc(docId);
      if (docNode?.cover) ymeta.set('cover', docNode.cover);
    }

    if (yTitle && yTitle !== title && !titleFocused.current) {
      setLocalTitle(yTitle);
    }

    const observer = (event: Y.YMapEvent<any>) => {
      if (event.transaction.local) return;
      if (event.keysChanged.has('icon')) {
        const newIcon = (ymeta.get('icon') as string) || '📄';
        setDocEmoji(newIcon);
        kbStore.applyRemoteDocMeta(docId, { icon: newIcon });
      }
      if (event.keysChanged.has('cover')) {
        const newCover = (ymeta.get('cover') as string | null) || null;
        setCoverGradient(newCover);
        kbStore.applyRemoteDocMeta(docId, { cover: newCover });
      }
      if (event.keysChanged.has('title')) {
        const newTitle = ymeta.get('title') as string;
        if (newTitle !== undefined && !titleFocused.current) {
          setLocalTitle(newTitle);
        }
      }
    };

    ymeta.observe(observer);
    return () => ymeta.unobserve(observer);
  }, [internalYdoc, docId, title]);

  const handleEmojiSelect = (emoji: string) => {
    setDocEmoji(emoji);
    internalYdoc.getMap('metadata').set('icon', emoji);
    kbStore.updateDocMeta(docId, { icon: emoji });
  };

  const handleCoverSelect = (gradient: string | null) => {
    setCoverGradient(gradient);
    const ymeta = internalYdoc.getMap('metadata');
    if (gradient) ymeta.set('cover', gradient);
    else ymeta.delete('cover');
    kbStore.updateDocMeta(docId, { cover: gradient });
  };

  const handleTitleChange = (val: string) => {
    setLocalTitle(val);
    internalYdoc.getMap('metadata').set('title', val);
  };

  useEffect(() => {
    const updateLock = () => setLockState({ ...kbStore.getLockState(docId) });
    updateLock();
    return kbStore.subscribe(updateLock);
  }, [docId]);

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

  const [provider, setProvider] = useState<HocuspocusProvider | null>(externalProvider || null);
  const handleStatelessRef = useRef<(event: { payload: string }) => void>(() => {});

  handleStatelessRef.current = ({ payload }: { payload: string }) => {
    try {
      const message = JSON.parse(payload);
      if (message.type === 'DOCUMENT_SAVE_FAILED') setSaveFailed(true);
      if (message.type === 'DOCUMENT_SAVE_RECOVERED') setSaveFailed(false);
      if (message.type === 'DOCUMENT_SAVED' && Array.isArray(message.snapshot)) {
        const ack = Y.decodeSnapshot(Uint8Array.from(message.snapshot));
        savedSnapshot.current = ack;
        const contentPending = !Y.equalSnapshots(Y.snapshot(internalYdoc), ack);
        setIsSaving(contentPending);
        if (!contentPending) {
          setReviewContentPending(false);
          bumpReviewPersistenceEpoch((epoch) => epoch + 1);
        }
      }
      if (message.type === 'DOC_LOCKED' || message.type === 'DOC_UNLOCKED') {
        kbStore.applyLockEvent(docId, message);
      }
      if (message.type === 'DOCUMENT_LOCK_REJECTED') {
        setServerReadOnly(true);
        toast.warning('文档已被定稿锁定，编辑写入已被拦截');
      }
      if (message.type === 'DOCUMENT_ACCESS') {
        setServerReadOnly(Boolean(message.readOnly));
        if (message.permission) {
          const normalized = normalizeDocPermission(message.permission);
          setDocEffectivePerm(normalized);
          kbStore.setDocEffectivePermission(docId, normalized);
        }
      }
      if (message.type === 'VERSION_RESTORED_RESET') {
        setIsSynced(false);
        provider?.destroy();
        // The revision in the cache key keeps historical drafts separate. Do not delete them.
        setInternalYdoc(new Y.Doc());
      }
    } catch {
      // Ignore unrelated stateless messages.
    }
  };

  useEffect(() => {
    if (externalProvider) {
      setProvider(externalProvider);
      setDraftChecked(true);
      return;
    }
    if (!token) {
      setProvider(null);
      setIsConnected(false);
      setIsSynced(true);
      setHasSyncedBody(true);
      setDraftChecked(true);
      return;
    }

    let stopped = false;
    let accessBlocked = false;
    let everSynced = false;
    let p: HocuspocusProvider | undefined;
    let cache: IndexeddbPersistence | undefined;
    let detached: Y.Doc | undefined;
    let authorityWritable = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let recordLocalEdit: ((update: Uint8Array, origin: unknown, doc: Y.Doc, transaction: Y.Transaction) => void) | undefined;

    setIsSynced(false);
    setHasSyncedBody(false);
    setOpenIssue(null);
    setDraftChecked(false);
    setDraftNotice({});
    resumeDraft.current = undefined;

    const preventAccess = (issue: 'unavailable' | 'session') => {
      if (stopped || accessBlocked) return;
      accessBlocked = true;
      authorityWritable = false;
      if (openTimer) clearTimeout(openTimer);
      if (retryTimer) clearTimeout(retryTimer);
      setOpenIssue(issue);
      setSaveFailed(false);
      setServerReadOnly(true);
      setIsConnected(false);
      setIsSynced(false);
      setHasSyncedBody(false);
      setDocEffectivePerm(DocPermission.NONE);
      setDraftNotice({});
      resumeDraft.current = undefined;
      kbStore.setDocEffectivePermission(docId, DocPermission.NONE);
      accessLostCallback.current?.();
      // Close the refused socket without clearing previously saved user-local history.
      queueMicrotask(() => { if (!stopped) p?.destroy(); });
    };

    const setupDraft = async (revision: string) => {
      if (!currentUser.id || typeof indexedDB === 'undefined' || !p) {
        if (!stopped) setDraftChecked(true);
        return;
      }
      // Server data is authoritative at the first completed sync, not at component creation.
      // Initialize a separate draft document first, never connecting IndexedDB directly to the provider.
      const authoritativeVector = Y.encodeStateVector(internalYdoc);
      const base = `syncnote-draft:${currentUser.id}:${docId}:${revision}`;
      const pending: Uint8Array[] = [];
      const separate: Uint8Array[] = [];
      let readyForWrites = false;
      let storageUnavailable = false;
      try {
        detached = new Y.Doc();
        cache = new IndexeddbPersistence(`${base}:authoritative`, detached);
        const stable = detached;
        const adapter = cache;
        const deadline = new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('读取本机草稿超时')), LOCAL_DRAFT_CHECK_TIMEOUT_MS);
        });
        const [authority, legacy] = await Promise.race([
          Promise.all([
            adapter.whenSynced.then(() => adapter.get(LOCAL_AUTHORITY_KEY)),
            readLegacyDraft(base).catch(() => {
              storageUnavailable = true;
              return null;
            }),
          ]),
          deadline,
        ]);
        if (stopped || accessBlocked) return;
        const inspect = (candidate: Y.Doc, anchor?: Uint8Array) => {
          const outcome = classifyDraft(internalYdoc, candidate, anchor);
          if (outcome === 'separate') separate.push(Y.encodeStateAsUpdate(candidate));
          if (outcome === 'compatible') pending.push(Y.encodeStateAsUpdate(candidate));
          return outcome;
        };
        const marker = authority instanceof ArrayBuffer ? new Uint8Array(authority) :
          authority instanceof Uint8Array ? authority : undefined;
        const stableOutcome = inspect(stable, marker);
        readyForWrites = stableOutcome !== 'separate';
        if (legacy) {
          const old = new Y.Doc();
          try {
            Y.applyUpdate(old, legacy);
            inspect(old);
          } finally {
            old.destroy();
          }
        }
        if (readyForWrites) {
          if (!marker || stableOutcome === 'covered') {
            await Promise.race([adapter.set(LOCAL_AUTHORITY_KEY, Uint8Array.from(authoritativeVector).buffer), deadline]);
          }
          if (stopped || accessBlocked) return;
          recordLocalEdit = (_update, origin, _doc, transaction) => {
            if (accessBlocked || (!transaction.local && origin !== LOCAL_DRAFT_REPLAY)) return;
            try {
              // Capture dependencies of this real edit too. Merely opening or reading a doc
              // does not save the remote state as a new draft.
              const delta = Y.encodeStateAsUpdate(internalYdoc, Y.encodeStateVector(stable));
              Y.applyUpdate(stable, delta);
            } catch {
              if (!stopped) setDraftNotice((notice) => ({ ...notice, unavailable: true }));
            }
          };
          internalYdoc.on('update', recordLocalEdit);
        }
      } catch {
        storageUnavailable = true;
      } finally {
        if (timeout) clearTimeout(timeout);
        if (!stopped && !accessBlocked) {
          setDraftNotice({
            pending: pending.length > 0,
            separate: separate.length ? separate : undefined,
            unavailable: storageUnavailable || (!readyForWrites && separate.length > 0),
          });
          resumeDraft.current = () => {
            if (stopped || !p?.isSynced || !authorityWritable || kbStore.getLockState(docId).isLocked) return;
            const update = pending.length ? Y.mergeUpdates(pending) : null;
            if (update && !Y.snapshotContainsUpdate(Y.snapshot(internalYdoc), update)) {
              setIsSaving(true);
              setReviewContentPending(true);
              Y.applyUpdate(internalYdoc, update, LOCAL_DRAFT_REPLAY);
            }
            pending.length = 0;
            setDraftNotice((notice) => notice.pending ? { ...notice, pending: false } : notice);
          };
          if (!readModeRef.current) resumeDraft.current();
          setDraftChecked(true);
        }
      }
    };

    const boot = () => {
      if (stopped || accessBlocked) return;
      void apiClient.getDocument(docId).then((record) => {
        if (stopped || accessBlocked) return;
        const revision = record.collabRevision || 'initial';
        const previous = connectionBinding.current;
        if (previous?.doc === internalYdoc && (previous.revision !== revision || previous.actor !== currentUser.id)) {
          // A manual reconnect can discover a restore that happened while offline.
          // A new revision must start with an empty Y.Doc, not with the prior tree.
          setInternalYdoc(new Y.Doc());
          return;
        }
        connectionBinding.current = { doc: internalYdoc, revision, actor: currentUser.id };
        const normalizedPerm = normalizeDocPermission(record.effectivePermission);
        if (normalizedPerm === DocPermission.NONE) { preventAccess('unavailable'); return; }
        setDocEffectivePerm(normalizedPerm);
        setDocumentIdentity({
          docId,
          workspaceId: record.workspaceId,
          creatorId: record.createdBy || null,
        });
        kbStore.setDocEffectivePermission(docId, normalizedPerm);
        if (record.isLocked) {
          kbStore.applyLockEvent(docId, {
            type: 'DOC_LOCKED',
            lockedBy: record.lockedBy || undefined,
            username: record.lockedByName || undefined,
            lockedAt: record.lockedAt || undefined,
            lockReason: record.lockReason ?? null,
            reviewAt: record.reviewAt,
          });
        } else {
          kbStore.applyLockEvent(docId, { type: 'DOC_UNLOCKED', reviewAt: record.reviewAt });
        }

        let initialized = false;
        const prepareIfWritable = () => {
          if (stopped || !p?.isSynced) return;
          const mayCache = !forceReadOnly && authorityWritable && !kbStore.getLockState(docId).isLocked;
          if (!initialized && mayCache) {
            initialized = true;
            setDraftChecked(false);
            void setupDraft(revision);
          } else if (!initialized) {
            setDraftChecked(true);
          } else if (!readModeRef.current) {
            resumeDraft.current?.();
          }
        };
        p = new HocuspocusProvider({
          url: serverUrl,
          name: docId,
          token: JSON.stringify({ accessToken: apiClient.getToken() || token, revision }),
          document: internalYdoc,
          onAuthenticated: ({ scope }) => {
            if (stopped) return;
            authorityWritable = scope === 'read-write';
            setServerReadOnly(!authorityWritable);
          },
          onSynced: ({ state }) => {
            if (stopped || accessBlocked) return;
            setIsSynced(state);
            if (!state) return;
            everSynced = true;
            if (openTimer) clearTimeout(openTimer);
            setOpenIssue(null);
            setHasSyncedBody(true);
            const ack = savedSnapshot.current;
            if (ack && Y.equalSnapshots(Y.snapshot(internalYdoc), ack)) setIsSaving(false);
            prepareIfWritable();
          },
          onStateless: (event) => {
            if (stopped || accessBlocked) return;
            handleStatelessRef.current(event);
            try {
              const message = JSON.parse(event.payload);
              if (message.type === 'DOC_LOCKED' || message.type === 'DOCUMENT_LOCK_REJECTED') {
                authorityWritable = false;
              }
              if (message.type === 'DOCUMENT_ACCESS') {
                if (message.permission && normalizeDocPermission(message.permission) === DocPermission.NONE) {
                  preventAccess('unavailable');
                  return;
                }
                authorityWritable = message.readOnly === false;
                prepareIfWritable();
              }
            } catch { /* unrelated provider message */ }
          },
          onAuthenticationFailed: ({ reason }) => {
            if (stopped || accessBlocked) return;
            setIsSynced(false);
            if (reason === 'DOCUMENT_RESTORED') {
              p?.destroy();
              setInternalYdoc(new Y.Doc());
              return;
            }
            const issue = documentOpenIssueForCollaboration(reason);
            preventAccess(issue);
          },
          onConnect: () => { if (!stopped && !accessBlocked) setIsConnected(true); },
          onDisconnect: () => {
            if (!stopped && !accessBlocked) {
              setIsConnected(false);
              setIsSynced(false);
            }
          },
          onClose: ({ event }) => {
            if (stopped || accessBlocked) return;
            if (event.code === 4403) {
              const issue = documentOpenIssueForCollaboration(event.reason);
              preventAccess(issue);
              return;
            }
            setIsConnected(false);
            setIsSynced(false);
            if (everSynced || event.code === 1006) setOpenIssue('retryable');
          },
        });
        setProvider(p);
        setSaveFailed(false);
      }).catch((error) => {
        if (stopped || accessBlocked) return;
        const issue = documentOpenIssueForStatus(error instanceof ApiRequestError ? error.status : undefined);
        if (issue !== 'retryable') { preventAccess(issue); return; }
        setIsSynced(false);
        setOpenIssue(issue);
        const rateLimit = error instanceof ApiRequestError ? error.retryAfterSeconds : undefined;
        retryTimer = setTimeout(boot, Math.max(PROVIDER_RETRY_DELAY_MS, (rateLimit || 0) * 1000));
      });
    };

    openTimer = setTimeout(() => {
      if (!stopped && !accessBlocked && !everSynced) setOpenIssue('retryable');
    }, 12000);
    boot();
    return () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (timeout) clearTimeout(timeout);
      if (openTimer) clearTimeout(openTimer);
      if (recordLocalEdit) internalYdoc.off('update', recordLocalEdit);
      p?.destroy();
      if (cache) {
        void cache.destroy().catch(() => {}).finally(() => detached?.destroy());
      }
    };
  }, [docId, token, serverUrl, internalYdoc, externalProvider, forceReadOnly, currentUser.id, openAttempt, savedSnapshot, setIsSaving, setSaveFailed]);

  useEffect(() => {
    if (!externalProvider) return;
    const handleSynced = ({ state }: { state: boolean }) => {
      setIsSynced(state);
      if (state) setHasSyncedBody(true);
    };
    const handleDisconnect = () => setIsSynced(false);
    const onStateless = (event: { payload: string }) => handleStatelessRef.current(event);
    handleSynced({ state: externalProvider.isSynced });
    externalProvider.on('synced', handleSynced);
    externalProvider.on('disconnect', handleDisconnect);
    externalProvider.on('stateless', onStateless);
    return () => {
      externalProvider.off('synced', handleSynced);
      externalProvider.off('disconnect', handleDisconnect);
      externalProvider.off('stateless', onStateless);
    };
  }, [externalProvider]);

  useEffect(() => {
    if (!provider || !provider.awareness) return;
    provider.setAwarenessField('user', currentUser);

    const updateUsers = () => {
      if (!provider.awareness) return;
      const states = Array.from(provider.awareness.getStates().values());
      const users = states.map((s: any) => s.user).filter(Boolean) as CollabUser[];
      // 同一用户多标签页/重连残留会产生重复 awareness 条目，按 id（缺省按姓名）去重
      const seen = new Set<string>();
      const unique = users.filter((u) => {
        const key = u.id || u.name;
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      setActiveUsers(unique);
    };

    provider.awareness.on('change', updateUsers);
    updateUsers();

    return () => {
      provider.awareness?.off('change', updateUsers);
    };
  }, [provider, currentUser]);

  useEffect(() => {
    if (!token) return;
    const waiting = new AbortController();
    const unregister = kbStore.registerDocumentSaveBarrier(docId, async () => {
      if (!provider?.isSynced || !canSwitchReadMode) throw new Error('文稿尚未同步，或没有保存快照的权限。');
      const ack = savedSnapshot.current;
      if (ack && Y.equalSnapshots(Y.snapshot(internalYdoc), ack)) return;
      const requiredUpdate = Y.encodeStateAsUpdate(internalYdoc);

      await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          window.clearTimeout(timeout);
          provider.off('stateless', checkSaved);
          provider.off('disconnect', interrupted);
          waiting.signal.removeEventListener('abort', interrupted);
          if (error) reject(error);
          else resolve();
        };
        const checkSaved = () => {
          const persisted = savedSnapshot.current;
          if (persisted && Y.snapshotContainsUpdate(persisted, requiredUpdate)) finish();
        };
        const interrupted = () => finish(new Error('协同连接已变化，请重新保存快照。'));
        const timeout = window.setTimeout(() => finish(new Error('正文尚未保存，请稍后重试。')), 12000);
        waiting.signal.addEventListener('abort', interrupted, { once: true });
        provider.on('stateless', checkSaved);
        provider.on('disconnect', interrupted);
      });
    });
    return () => {
      waiting.abort();
      unregister();
    };
  }, [docId, internalYdoc, canSwitchReadMode, provider, savedSnapshot, token]);

  const [charCount, setCharCount] = useState<number>(0);
  const [showFormattingBar, setShowFormattingBar] = useState<boolean>(() =>
    getShowToolbarPreference(),
  );
  const isHydratingRef = useRef(false);
  const [isFullWidth, setIsFullWidth] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('noter:full-width') === 'true';
    } catch {
      return false;
    }
  });
  const { resolved: resolvedTheme, toggle: toggleTheme } = useTheme();

  const toggleFullWidth = useCallback(() => {
    setIsFullWidth((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('noter:full-width', String(next));
      } catch {}
      return next;
    });
  }, []);

  const showSlashMenuRef = useRef(showSlashMenu);
  showSlashMenuRef.current = showSlashMenu;
  const filteredSlashCommandsRef = useRef<SlashCommandItem[]>([]);
  const selectedSlashIndexRef = useRef(selectedSlashIndex);
  selectedSlashIndexRef.current = selectedSlashIndex;
  const subSlashIndexRef = useRef(subSlashIndex);
  subSlashIndexRef.current = subSlashIndex;
  const executeSlashCommandRef = useRef<((action: () => void) => void) | null>(null);

  const editor = useEditor(
    {
      extensions: [
        ...buildContentExtensions({ collaboration: true }),
        Collaboration.configure({
          document: internalYdoc,
        }),
        ...(provider ? [CollaborationCaret.configure({ provider, user: currentUser })] : []),
      ],
      editable: !isEditorReadOnly,
      editorProps: {
        attributes: {
          spellcheck: 'false',
        },
        handleKeyDown: (_view, event) => {
          if (event.isComposing || _view.composing || event.keyCode === 229) {
            return false;
          }
          if (!showSlashMenuRef.current || filteredSlashCommandsRef.current.length === 0) {
            return false;
          }
          const activeCmd = filteredSlashCommandsRef.current[selectedSlashIndexRef.current];
          const activeSubList = activeCmd?.children || [];
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (subSlashIndexRef.current !== null && activeSubList.length > 0) {
              setSubSlashIndex((prev) => ((prev ?? 0) + 1) % activeSubList.length);
            } else {
              setSelectedSlashIndex((prev) => (prev + 1) % filteredSlashCommandsRef.current.length);
              setSubSlashIndex(null);
            }
            return true;
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (subSlashIndexRef.current !== null && activeSubList.length > 0) {
              setSubSlashIndex((prev) => ((prev ?? 0) - 1 + activeSubList.length) % activeSubList.length);
            } else {
              setSelectedSlashIndex(
                (prev) =>
                  (prev - 1 + filteredSlashCommandsRef.current.length) %
                  filteredSlashCommandsRef.current.length,
              );
              setSubSlashIndex(null);
            }
            return true;
          }
          if (event.key === 'ArrowRight') {
            if (activeSubList.length > 0 && subSlashIndexRef.current === null) {
              event.preventDefault();
              setSubSlashIndex(0);
              return true;
            }
            return false;
          }
          if (event.key === 'ArrowLeft') {
            if (subSlashIndexRef.current !== null) {
              event.preventDefault();
              setSubSlashIndex(null);
              return true;
            }
            return false;
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            if (subSlashIndexRef.current !== null && activeSubList[subSlashIndexRef.current]?.action) {
              executeSlashCommandRef.current?.(activeSubList[subSlashIndexRef.current].action!);
            } else if (activeSubList.length > 0) {
              setSubSlashIndex(0);
            } else if (activeCmd?.action) {
              executeSlashCommandRef.current?.(activeCmd.action);
            }
            return true;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            if (subSlashIndexRef.current !== null) {
              setSubSlashIndex(null);
            } else {
              dismissSlashMenu();
            }
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: ed }) => {
        setCharCount(ed.state.doc.textContent.length);
        const canPersistOfflineContent =
          !isHydratingRef.current &&
          ed.isEditable &&
          (seededYdocsRef.current.has(internalYdoc) ||
            Boolean(provider) ||
            Boolean(externalProvider) ||
            ed.getText().trim().length > 0);
        if (canPersistOfflineContent) {
          const text = ed.getText();
          const json = ed.getJSON();
          if (text !== undefined) kbStore.updateDocContent(docId, text, json);
        }

        if (!ed.isFocused) return;
        const { from } = ed.state.selection;
        const resolved = ed.state.doc.resolve(from);
        const lineStart = resolved.start();
        const textBefore = ed.state.doc.textBetween(lineStart, from, '\n', '\0');
        const lastSlashIndex = textBefore.lastIndexOf('/');
        if (lastSlashIndex === 0 || (lastSlashIndex > 0 && /\s/.test(textBefore[lastSlashIndex - 1]))) {
          const query = textBefore.slice(lastSlashIndex + 1);
          if (!/\s/.test(query)) {
            const slashPos = lineStart + lastSlashIndex;
            setSlashStartPos(slashPos);
            setSlashQuery(query);

            const domSelection = window.getSelection();
            if (domSelection && domSelection.rangeCount > 0) {
              const rect = domSelection.getRangeAt(0).getBoundingClientRect();
              if (rect && rect.top > 0) {
                setManualInsertPos(null);
                setTablePickerOnly(false);
                setSlashMenuPos(rect);
                setShowSlashMenu(true);
                return;
              }
            }
          }
        }
        setShowSlashMenu(false);
        setSlashQuery('');
        setSlashStartPos(null);
        setSubSlashIndex(null);
      },
    },
    [internalYdoc, provider],
  );

  const openAttachmentPicker = useCallback(() => {
    if (isEditorReadOnly || uploadInFlight.current) return;
    if (!token) {
      setUploadError('请连接服务并登录后上传附件。');
      return;
    }
    fileInputRef.current?.click();
  }, [isEditorReadOnly, token]);

  const slashCommands: SlashCommandItem[] = useMemo(
    () => buildSlashCommands(editor, openAttachmentPicker),
    [editor, openAttachmentPicker],
  );

  const flattenedSlashCommands: SlashCommandItem[] = useMemo(
    () => flattenSlashCommands(slashCommands),
    [slashCommands],
  );

  const filteredSlashCommands: SlashCommandItem[] = useMemo(() => {
    if (!slashQuery.trim()) return slashCommands;
    const q = slashQuery.toLowerCase().trim();
    return flattenedSlashCommands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.id.toLowerCase().includes(q) ||
        cmd.keywords.some((k) => k.toLowerCase().includes(q)),
    );
  }, [slashCommands, flattenedSlashCommands, slashQuery]);

  filteredSlashCommandsRef.current = filteredSlashCommands;

  useEffect(() => {
    setSelectedSlashIndex(0);
    setSubSlashIndex(null);
  }, [slashQuery, showSlashMenu, filteredSlashCommands.length]);

  const selectedCellTable = useEditorState({
    editor,
    selector: ({ editor: current }) => current?.isActive('table') ?? false,
  });

  const openInsertMenu = (anchor: SlashAnchor, insertPos: number | null, onlyTable = false) => {
    setSlashStartPos(null);
    setManualInsertPos(insertPos);
    setTablePickerOnly(onlyTable);
    setSlashQuery('');
    setSelectedSlashIndex(0);
    setSubSlashIndex(null);
    setSlashMenuPos(anchor);
    setShowSlashMenu(true);
  };

  const executeSlashCommand = useCallback(
    (action: () => void) => {
      if (!editor?.isEditable) return;
      const { from } = editor.state.selection;
      if (slashStartPos !== null && slashStartPos < from) {
        editor.commands.deleteRange({ from: slashStartPos, to: from });
      } else if (manualInsertPos !== null) {
        const pos = Math.min(manualInsertPos, editor.state.doc.content.size);
        editor.chain().insertContentAt(pos, { type: 'paragraph' }).setTextSelection(pos + 1).run();
      }
      action();
      setShowSlashMenu(false);
      setSlashQuery('');
      setSlashStartPos(null);
      setSubSlashIndex(null);
    },
    [editor, slashStartPos, manualInsertPos],
  );

  executeSlashCommandRef.current = executeSlashCommand;

  useEffect(() => {
    if (editor && typeof window !== 'undefined') {
      (window as any).__syncnoteEditor = editor;
    }
    return () => {
      if (typeof window !== 'undefined' && (window as any).__syncnoteEditor === editor) {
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

  const seededYdocsRef = useRef<WeakSet<Y.Doc>>(new WeakSet());

  useEffect(() => {
    if (!editor || externalProvider || provider) return;
    // The offline reader is separate. Injecting REST/Markdown content into a live
    // authenticated Y.Doc would transmit a second, unrelated root tree on reconnection.
    if (token) return;
    if (seededYdocsRef.current.has(internalYdoc)) return;
    if (editor.state.doc.textContent.trim().length > 0) {
      seededYdocsRef.current.add(internalYdoc);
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
    seededYdocsRef.current.add(internalYdoc);
    isHydratingRef.current = true;
    const wasEditable = editor.isEditable;
    try {
      if (!wasEditable) {
        editor.setEditable(true, false);
      }
      const initialContent = validAst ?? mdImporter.render(md!);
      editor.commands.setContent(initialContent, { emitUpdate: true });
      setCharCount(editor.state.doc.textContent.length);
    } catch {
      // Ignore malformed demo content fallback
    } finally {
      if (!wasEditable && !editor.isDestroyed) {
        editor.setEditable(false, false);
      }
      queueMicrotask(() => {
        isHydratingRef.current = false;
      });
    }
  }, [editor, docId, internalYdoc, token, externalProvider, provider]);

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
          lockPopoverOpen ||
          saveTemplateOpen ||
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
  }, [canSwitchReadMode, isViewOnlyMode, lockPopoverOpen, saveTemplateOpen]);

  const handleLockConfirm = async (e?: React.FormEvent) => {
    e?.preventDefault();
    let resolvedReviewAt: string | undefined;
    if (lockReviewPreset === '30d') {
      resolvedReviewAt = computeReviewAtAfterDays(30);
    } else if (lockReviewPreset === '90d') {
      resolvedReviewAt = computeReviewAtAfterDays(90);
    } else if (lockReviewPreset === '180d') {
      resolvedReviewAt = computeReviewAtAfterDays(180);
    } else if (lockReviewPreset === 'custom') {
      const iso = dateInputToReviewAtIso(lockReviewDateInput);
      if (!iso) {
        toast.error('请选择有效的自定义复审到期日');
        return;
      }
      resolvedReviewAt = iso;
    }

    try {
      await kbStore.acquireLock(
        docId,
        myUserId,
        currentUser.name,
        lockReasonInput.trim() || undefined,
        resolvedReviewAt,
      );
      setLockReasonInput('');
      setLockReviewPreset('none');
      setLockReviewDateInput('');
      const updatedLock = kbStore.getLockState(docId);
      setLockState({ ...updatedLock });
      setDocReviewAt(kbStore.findDoc(docId)?.reviewAt ?? updatedLock.reviewAt ?? null);
      setLockPopoverOpen(false);
      toast.success('已开启定稿治理锁定');
    } catch (error) {
      toast.error(`定稿锁定失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleOpenSaveAsTemplate = () => {
    setTemplateTitle(localTitle.trim() || title || '未命名模板');
    setTemplateCategory(SAVE_TEMPLATE_CATEGORIES[0]);
    setTemplateDescription('');
    setSaveTemplateError('');
    setSaveTemplateOpen(true);
  };

  const handleSaveAsTemplateSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingTemplate) return;
    const cleanTitle = templateTitle.trim();
    if (!cleanTitle) {
      setSaveTemplateError('请填写模板名称');
      return;
    }
    const workspaceId = kbStore.findDoc(docId)?.workspaceId || kbStore.getActiveWorkspace()?.id || 'ws-default';
    if (!kbStore.isOnline()) {
      setSavingTemplate(true);
      setSaveTemplateError('');
      try {
        const now = new Date().toISOString();
        const offlineTemplate: WorkspaceTemplateDto = {
          id: `offline-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          workspaceId,
          title: cleanTitle,
          description: templateDescription.trim(),
          category: templateCategory,
          icon: docEmoji || kbStore.findDoc(docId)?.icon || null,
          contentAst: editor?.getJSON() || kbStore.getDocContentAst(docId) || { type: 'doc', content: [] },
          createdBy: myUserId,
          creatorName: currentUser.name,
          createdAt: now,
          updatedAt: now,
        };
        let existing: WorkspaceTemplateDto[] = [];
        try {
          const raw = window.localStorage.getItem(OFFLINE_TEMPLATES_STORAGE_KEY);
          const parsed = raw ? JSON.parse(raw) : [];
          if (Array.isArray(parsed)) existing = parsed;
        } catch {
          existing = [];
        }
        window.localStorage.setItem(
          OFFLINE_TEMPLATES_STORAGE_KEY,
          JSON.stringify([offlineTemplate, ...existing]),
        );
        setSaveTemplateOpen(false);
        toast.success('已保存为本地体验模板');
      } catch {
        setSaveTemplateError('保存本地体验模板失败，请检查浏览器本地存储空间');
      } finally {
        setSavingTemplate(false);
      }
      return;
    }

    setSavingTemplate(true);
    setSaveTemplateError('');
    try {
      await apiClient.createWorkspaceTemplate(workspaceId, {
        sourceDocId: docId,
        title: cleanTitle,
        category: templateCategory,
        description: templateDescription.trim() || undefined,
        icon: docEmoji || kbStore.findDoc(docId)?.icon || null,
      });
      setSaveTemplateOpen(false);
      toast.success('已保存为空间模板');
    } catch (error) {
      const message = formatApiErrorMessage(error, '保存空间模板失败，请稍后重试');
      setSaveTemplateError(message);
      toast.error(message);
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleUnlock = async () => {
    try {
      await kbStore.unlock(docId, myUserId);
      setLockState({ ...kbStore.getLockState(docId) });
      toast.success('已解除定稿锁定');
    } catch (error) {
      toast.error(`解除定稿失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleImportMarkdown = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor || isEditorReadOnly) return;
    try {
      const text = await file.text();
      const html = mdImporter.render(text);
      editor.chain().focus().insertContent(html).run();
      toast.success(`已导入 ${file.name}`);
    } catch (err) {
      toast.error(`导入 Markdown 失败：${err instanceof Error ? err.message : '格式解析异常'}`);
    }
  };

  const handleEditorMouseMove = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const pre = target.closest('pre') as HTMLPreElement | null;
    if (pre && pre.closest('.ProseMirror')) {
      if (hoveredCodePre?.pre === pre) return;
      const rect = pre.getBoundingClientRect();
      const codeEl = pre.querySelector('code');
      setHoveredCodePre({
        pre,
        top: Math.max(60, rect.top + 8),
        right: Math.max(12, window.innerWidth - rect.right + 8),
        code: codeEl?.textContent || pre.textContent || '',
      });
    } else if (hoveredCodePre && !target.closest('.code-floating-copy-btn')) {
      setHoveredCodePre(null);
    }
  };

  const handleEditorClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const markEl = target.closest('.syncnote-comment-mark') as HTMLElement | null;
    if (markEl) {
      const commentId = markEl.getAttribute('data-comment-id');
      if (commentId) {
        const rect = markEl.getBoundingClientRect();
        setActiveCommentId(commentId);
        setActiveCommentPos({
          top: Math.max(56, Math.min(window.innerHeight - 280, rect.bottom + 8)),
          left: Math.max(20, Math.min(window.innerWidth - 360, rect.left)),
        });
        setActiveReplyText('');
        return;
      }
    }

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
        (editor.chain().focus() as any)
          .updateCalloutAttrs({ type: next.nextType, icon: next.nextIcon })
          .run();
      }
    }
  };

  const handleAttachmentUpload = async (files: File[]) => {
    if (!editor || isEditorReadOnly || uploadInFlight.current || files.length === 0) return;
    if (!token) {
      setUploadError('请连接服务并登录后上传附件。');
      return;
    }

    const workspaceId = kbStore.getActiveWorkspace()?.id;
    uploadInFlight.current = true;
    setIsUploadingAttachment(true);
    setUploadError(null);
    const failures: string[] = [];
    let uploaded = 0;
    let hasStandaloneFiles = false;
    try {
      for (const file of files) {
        if (editor.isDestroyed) break;
        if (!editor.isEditable) {
          failures.push('当前文档已切换为只读，剩余文件暂停上传。');
          break;
        }
        let confirmed = false;
        try {
          const attachment = await apiClient.uploadAttachment(file, workspaceId, docId);
          confirmed = true;
          uploaded++;
          if (!file.type.startsWith('image/')) {
            hasStandaloneFiles = true;
            continue;
          }

          const inserted = !editor.isDestroyed && editor.isEditable && editor
            .chain()
            .focus()
            .insertContent({
              type: 'image',
              attrs: { alt: attachment.filename, attachmentId: attachment.attachmentId },
            })
            .run();
          if (!inserted) hasStandaloneFiles = true;
        } catch (err) {
          if (confirmed) hasStandaloneFiles = true;
          const reason = err instanceof Error ? err.message : '请重试';
          failures.push(confirmed ? `${file.name} 已上传，插入图片失败：${reason}` : `${file.name}：${reason}`);
        }
      }
      if (!editor.isDestroyed) {
        if (uploaded > 0) {
          onAttachmentsUploaded?.(hasStandaloneFiles);
          toast.success(`已上传 ${uploaded} 个附件`);
        }
        if (failures.length > 0) setUploadError(failures.join('；'));
      }
    } finally {
      uploadInFlight.current = false;
      if (!editor.isDestroyed) setIsUploadingAttachment(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.currentTarget.files ?? []);
    e.currentTarget.value = '';
    void handleAttachmentUpload(files);
  };

  const openSelectionDiscussion = () => {
    if (!editor || isEditorReadOnly || !canComment) return;
    const { from, to } = editor.state.selection;
    const text = editor.state.doc.textBetween(from, to, ' ');
    if (from === to || !text.trim()) {
      toast.info('先选中一段正文，再对选中的文字添加批注。');
      return;
    }
    setSelectedCommentRange({ from, to, text });
    if (isFocusMode && !onInspectorDrawerChange) onToggleFocusMode?.();
    setActiveInspector('comments');
  };

  const handleCreateInlineComment = async (content: string) => {
    const trimmed = content.trim();
    if (!trimmed || !selectedCommentRange || !editor) return;
    const { from, to, text } = selectedCommentRange;
    const selectionStillMatches = from >= 1 && to <= editor.state.doc.content.size &&
      from < to && editor.state.doc.textBetween(from, to, ' ') === text;
    if (isEditorReadOnly || !selectionStillMatches) {
      const payload = `> ${text}

${trimmed}`;
      const created = await kbStore.addComment(docId, payload);
      setDocComments((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]));
      setSelectedCommentRange(null);
      if (!selectionStillMatches) toast.info('所选正文已变化，引用已保留为文字。');
      return;
    }

    const anchorMarkId = `comment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    editor.chain().setTextSelection({ from, to }).setComment({ commentId: anchorMarkId, isResolved: false }).run();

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
  };

  const handleToggleResolveInline = async (commentId: string) => {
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
  };

  const handleAddInlineReply = async (parentCommentId: string, overrideContent?: string) => {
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
  };

  const handleCreateDocComment = async (content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    const created = await kbStore.addComment(docId, trimmed);
    setDocComments((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]));
  };

  const scrollToCommentAnchor = useCallback(
    (anchorMarkId: string): boolean => {
      if (!editor || !anchorMarkId) return false;
      const marks = Array.from(editor.view.dom.querySelectorAll<HTMLElement>('mark[data-comment-id]'));
      const targetEl = marks.find((el) => el.getAttribute('data-comment-id') === anchorMarkId);
      if (!targetEl) return false;
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      marks.forEach((el) => el.classList.remove('nt-comment-flash'));
      void targetEl.offsetWidth;
      targetEl.classList.add('nt-comment-flash');
      setTimeout(() => {
        targetEl.classList.remove('nt-comment-flash');
      }, 1700);
      return true;
    },
    [editor],
  );

  const handleDeleteInlineComment = async (commentId: string, anchorMarkId?: string | null) => {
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
  };

  const offlineFallback = useMemo(() => {
    if (!token || isOnline || hasSyncedBody) return undefined;
    const ast = kbStore.getDocContentAst(docId);
    if (ast?.type === 'doc' && Array.isArray(ast.content) && ast.content.length > 0) return ast;
    const markdown = kbStore.findDoc(docId)?.contentMd?.trim();
    return markdown ? mdImporter.render(markdown) : undefined;
  }, [docId, token, isOnline, hasSyncedBody, isSynced]);

  const watermarkDataUri = useMemo(() => {
    if (!watermarkEnabled) return '';
    const fill = resolvedTheme === 'dark' ? 'rgba(242,239,233,0.045)' : 'rgba(25,25,24,0.045)';
    const label = `Noter · ${currentUser.name || 'Internal'}`;
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='320' height='210'><text x='50%' y='50%' fill='${fill}' font-family='monospace' font-size='11' letter-spacing='1.5' text-anchor='middle' transform='rotate(-26 160 105)'>${label}</text></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }, [watermarkEnabled, resolvedTheme, currentUser.name]);

  if (openIssue === 'unavailable' || openIssue === 'session' || (openIssue === 'retryable' && !hasSyncedBody && !offlineFallback)) {
    const title = openIssue === 'session' ? '登录已失效' : openIssue === 'unavailable' ? '无法打开此文档' : '暂时无法连接协作服务';
    const detail = openIssue === 'session' ? '请重新登录后访问。' : openIssue === 'unavailable'
      ? '文档可能已移除，或你不再拥有访问权限。' : '链接和本机草稿不会删除。检查网络后可以重试。';
    return (
      <section className="noter-doc-access" aria-label={title}>
        {!isSidebarOpen && onToggleSidebar && (
          <Button variant="ghost" size="icon" aria-label="展开侧边栏" onClick={onToggleSidebar} className="self-start">
            <PanelLeftOpen size={17} aria-hidden="true" />
          </Button>
        )}
        <div className="noter-doc-access-message" role="status">
          {openIssue === 'retryable' ? <AlertCircle size={22} aria-hidden="true" /> : <ShieldAlert size={22} aria-hidden="true" />}
          <h1>{title}</h1>
          <p>{detail}</p>
          <div className="flex flex-wrap gap-2">
            {openIssue === 'session' ? (
              // Reuse normal app authentication and refresh, keeping this document's URL.
              <Button variant="outline" onClick={() => window.location.reload()}>重新登录</Button>
            ) : (
              <Button variant="outline" onClick={() => setOpenAttempt((value) => value + 1)}>
                {openIssue === 'unavailable' ? '重试访问' : '重试连接'}
              </Button>
            )}
            {onNavigateHome && <Button variant="ghost" onClick={onNavigateHome}>返回空间门户</Button>}
          </div>
        </div>
      </section>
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
      {watermarkEnabled && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 bg-repeat"
          style={{ backgroundImage: watermarkDataUri }}
        />
      )}
      {saveFailed && (
        <div role="alert" className="bg-amber-500/15 px-4 py-2 text-sm text-amber-700 dark:text-amber-300">
          文档暂时无法保存到服务器，请保留此页面并检查服务状态。
        </div>
      )}

      <EditorHeader
        docId={docId}
        workspaceId={workspaceId}
        docEmoji={docEmoji}
        localTitle={localTitle}
        workspaceName={workspaceName}
        breadcrumbs={breadcrumbs}
        isSidebarOpen={isSidebarOpen}
        isFocusMode={isFocusMode}
        isFullWidth={isFullWidth}
        showFormattingBar={showFormattingBar}
        isOutlineOpen={activeInspector === 'outline' && !isFocusMode}
        commentsOpen={activeInspector === 'comments' && !isFocusMode}
        commentCount={docComments.filter((comment) => !comment.parentId && !comment.isResolved).length}
        readFirstEnabled={readFirstEnabled}
        onReadFirstPreferenceChange={!forceReadOnly && isAtLeastEdit(effectivePerm) ? (next) => {
          setReadFirstEnabled(next);
          setReadFirstPreference(next);
        } : undefined}
        resolvedTheme={resolvedTheme}
        isConnected={isConnected}
        isSynced={isSynced}
        isSaving={isSaving}
        saveFailed={saveFailed}
        hasProviderOrToken={Boolean(provider || token)}
        activeUsers={activeUsers}
        isLocked={isLocked}
        lockState={lockState}
        canUnlock={canUnlock}
        canViewHistory={canViewHistory}
        isEditorReadOnly={isEditorReadOnly}
        canSwitchReadMode={canSwitchReadMode}
        isViewOnlyMode={isViewOnlyMode}
        onToggleViewOnlyMode={changeReadMode}
        isFavorite={isFavorite}
        lockPopoverOpen={lockPopoverOpen}
        lockReasonInput={lockReasonInput}
        lockReviewPreset={lockReviewPreset}
        lockReviewDateInput={lockReviewDateInput}
        onLockReasonChange={setLockReasonInput}
        onLockReviewPresetChange={setLockReviewPreset}
        onLockReviewDateChange={setLockReviewDateInput}
        onToggleSidebar={onToggleSidebar}
        onNavigateHome={onNavigateHome}
        onSelectDoc={onSelectDoc}
        onOpenSearch={onOpenSearch}
        onToggleLockPopover={(e) => {
          e?.stopPropagation();
          setLockPopoverOpen((prev) => !prev);
        }}
        onLockConfirm={handleLockConfirm}
        onCloseLockPopover={() => {
          setLockPopoverOpen(false);
          setLockReviewPreset('none');
          setLockReviewDateInput('');
        }}
        onUnlock={() => void handleUnlock()}
        canSaveAsTemplate={canSaveAsTemplate}
        onOpenSaveAsTemplate={handleOpenSaveAsTemplate}
        canDuplicate={canCreateInWorkspace && !forceReadOnly && isAtLeastEdit(effectivePerm)}
        onDuplicateDoc={
          onDuplicateDoc
            ? () => {
                if (editor) {
                  kbStore.updateDocContent(docId, editor.getText(), editor.getJSON());
                }
                onDuplicateDoc();
              }
            : undefined
        }
        onOpenShare={onOpenShare}
        onToggleFavorite={onToggleFavorite}
        onOpenVersions={onOpenVersions ? () => onOpenVersions() : undefined}
        onToggleFormattingBar={() =>
          setShowFormattingBar((prev) => {
            const next = !prev;
            setShowToolbarPreference(next);
            return next;
          })
        }
        onToggleFullWidth={toggleFullWidth}
        onToggleFocusMode={onToggleFocusMode}
        onToggleTheme={toggleTheme}
        onToggleOutline={toggleOutline}
        onOpenComments={canComment ? toggleDiscussion : undefined}
        onDiscussSelection={canComment && !isEditorReadOnly ? openSelectionDiscussion : undefined}
        onExport={onExport}
        onOpenAudit={onOpenAudit}
        onOpenAttachments={onOpenAttachments}
        onTriggerImportMarkdown={() => mdImportInputRef.current?.click()}
      />

      {(draftNotice.pending || draftNotice.separate?.length || draftNotice.unavailable) ? (
        <div className="noter-draft-notice print:hidden" role="status">
          {draftNotice.pending && (
            <div>
              <span>本机有尚未保存的编辑。切换到编辑模式可恢复。</span>
              {canSwitchReadMode && <Button size="sm" variant="outline" onClick={() => changeReadMode(false)}>恢复本机编辑</Button>}
            </div>
          )}
          {draftNotice.separate?.length ? (
            <div>
              <span>旧缓存无法确认与当前版本同源，未合并。数据仍保留在本机。</span>
              {draftNotice.separate.map((update, index) => (
                <Button key={index} size="sm" variant="outline" onClick={() => {
                  const url = URL.createObjectURL(new Blob([Uint8Array.from(update).buffer], { type: 'application/octet-stream' }));
                  const link = document.createElement('a');
                  link.download = `noter-local-recovery-${index + 1}.yjs`;
                  link.href = url;
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}>导出旧缓存{draftNotice.separate!.length > 1 ? ` ${index + 1}` : ''}</Button>
              ))}
            </div>
          ) : null}
          {draftNotice.unavailable && (
            <p>暂无法确认本地草稿备份。继续编辑时，请等待服务器提示已同步再离开。</p>
          )}
        </div>
      ) : null}

      {!isEditorReadOnly && showFormattingBar && (
        <FormattingToolbar
          editor={editor}
          isUploadingAttachment={isUploadingAttachment}
          onTriggerAttachmentUpload={openAttachmentPicker}
          onOpenTablePicker={(anchor) => openInsertMenu(anchor, null, true)}
        />
      )}

      {/* 3. Main Canvas & Outline */}
      {token && (!isOnline || !isConnected || openIssue === 'retryable') && (
        <div role="status" className="print:hidden flex flex-wrap items-center gap-2 border-b border-line bg-subtle px-4 py-2 text-xs text-ink-muted">
          <span>{!isOnline ? '网络已断开，文稿暂时只读。' : openIssue ? '协作连接中断，已打开的正文保留在当前页面。' : '正在连接协作服务…'}</span>
          {openIssue === 'retryable' && <Button variant="ghost" size="sm" onClick={() => setOpenAttempt((value) => value + 1)}>重试连接</Button>}
        </div>
      )}
      <div className="sn-editor-workspace flex-1 flex min-h-0 overflow-hidden relative">
        <div ref={canvasScrollRef} className="noter-editor-scroll relative overflow-y-auto">
          <BlockDragHandle
            editor={editor}
            scrollContainerRef={canvasScrollRef}
            readOnly={isEditorReadOnly}
            onInsertBlockAfter={(blockIndex, anchorRect) => {
              const ranges = getTopLevelBlockRanges(editor.state.doc);
              const block = ranges[blockIndex];
              if (!block) return;
              const insertPos = block.pos + block.node.nodeSize;
              openInsertMenu(anchorRect, insertPos);
            }}
          />
          <div
            className={`cover-stage group ${
              coverGradient ? 'h-[168px] opacity-100' : 'h-0 opacity-0 border-b-transparent'
            }`}
          >
            {coverGradient && (
              <CoverPlateArt coverValue={coverGradient} isDark={resolvedTheme === 'dark'} />
            )}
            {!isEditorReadOnly && coverGradient && (
              <div className="cover-controls opacity-0 group-hover:opacity-100 transition-opacity">
                {COVER_PLATE_OPTIONS.filter((o) => o.kind === 'plate').map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleCoverSelect(opt.value)}
                    className={`cover-plate-btn ${coverGradient === opt.value ? 'active' : ''}`}
                  >
                    {opt.name}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleCoverSelect(null)}
                  className="cover-plate-btn"
                >
                  移除封面
                </button>
              </div>
            )}
          </div>

          {isUploadingAttachment && (
            <div role="status" className="bg-[var(--nt-accent-soft)] border-b border-[var(--nt-accent-border)] px-8 py-2 text-xs text-[var(--nt-ink)] flex items-center gap-2">
              <div className="w-3.5 h-3.5 border-2 border-[var(--nt-accent)] border-t-transparent rounded-full animate-spin" />
              <span>正在上传附件…</span>
            </div>
          )}
          {uploadError && (
            <div className="bg-[var(--nt-accent-soft)] border-b border-[var(--nt-accent-border)] px-8 py-2 text-xs text-[var(--nt-accent)] flex items-center justify-between">
              <span role="alert">附件上传提示：{uploadError}</span>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                aria-label="关闭附件上传提示"
                className="font-bold px-1 hover:opacity-75"
              >
                ×
              </button>
            </div>
          )}

          <div className="sn-editor-canvas noter-editor-canvas" data-wide={isFullWidth}>
            <DocumentMetaBar
              docEmoji={docEmoji}
              coverGradient={coverGradient}
              localTitle={localTitle}
              isEditorReadOnly={isEditorReadOnly}
              canEdit={!isEditorReadOnly}
              charCount={charCount}
              isConnected={isConnected}
              isSynced={isSynced}
              knowledgeContentChanging={reviewContentPending}
              knowledgeContentConnecting={Boolean(token && (!isSynced || !isConnected || !isOnline))}
              knowledgeSnapshotKey={kbStore.getVersions(docId)[0]?.id ?? ''}
              canSaveReviewSnapshot={Boolean(token && canSwitchReadMode)}
              knowledgePersistenceEpoch={reviewPersistenceEpoch}
              lockState={lockState}
              canUnlock={canUnlock}
              reviewAt={docReviewAt}
              workspaceTags={workspaceTags}
              attachedTagIds={attachedTagIds}
              ownerName={docCreatorName}
              workspaceId={rosterWorkspaceId}
              workspaceName={workspaceName}
              isRestricted={isRestrictedDoc}
              canViewHistory={canViewHistory}
              onOpenAttachments={onOpenAttachments}
              onOpenVersions={onOpenVersions ? () => onOpenVersions() : undefined}
              onOpenAudit={onOpenAudit}
              onUpdateReviewAt={(nextReviewAt) => {
                setDocReviewAt(nextReviewAt);
                kbStore.updateDocMeta(docId, { reviewAt: nextReviewAt });
              }}
              onSelectEmoji={handleEmojiSelect}
              onSelectCover={handleCoverSelect}
              onTitleChange={handleTitleChange}
              onTitleFocus={() => {
                titleFocused.current = true;
              }}
              onTitleBlur={async () => {
                titleFocused.current = false;
                const nextTitle = localTitle.trim();
                if (!nextTitle || nextTitle === title) {
                  setLocalTitle(title);
                  return;
                }
                const saved = await onTitleChange?.(nextTitle);
                if (saved === false && !titleFocused.current) setLocalTitle(title);
              }}
              onTitleEnter={() => editor?.commands.focus()}
              titleTextareaRef={titleTextareaRef}
              onAttachTag={(tagId) => kbStore.attachTag(docId, tagId)}
              onCreateTag={(name, color) => kbStore.createDocumentTag(docId, name, color)}
              onDetachTag={(tagId) => kbStore.detachTag(docId, tagId)}
              onUnlock={() => void handleUnlock()}
            />

            <div
              className={`relative pb-4 ${isEditorReadOnly ? 'noter-reader-content' : 'min-h-[220px]'}`}
              onMouseMove={handleEditorMouseMove}
              onClick={handleEditorClick}
              onPasteCapture={(e) => {
                const files = Array.from(e.clipboardData.files);
                if (!files.length) return;
                e.preventDefault();
                e.stopPropagation();
                if (isEditorReadOnly) {
                  toast.info(isLocked ? '文稿已定稿锁定，解锁后才可粘贴上传文件' : '当前为只读模式，无法粘贴上传文件');
                  return;
                }
                void handleAttachmentUpload(files);
              }}
              onDragOverCapture={(e) => {
                if (e.dataTransfer.types.includes('Files')) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = isEditorReadOnly ? 'none' : 'copy';
                }
              }}
              onDropCapture={(e) => {
                const files = Array.from(e.dataTransfer.files);
                if (!files.length) return;
                e.preventDefault();
                e.stopPropagation();
                if (isEditorReadOnly) {
                  toast.info(isLocked ? '文稿已定稿锁定，解锁后才可拖入上传文件' : '当前为只读模式，无法拖入上传文件');
                  return;
                }
                void handleAttachmentUpload(files);
              }}
            >
              {!isEditorReadOnly && isPlainEmptyParagraph && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-[0.45rem] select-none text-[15.5px] leading-[1.82] text-ink-subtle/75"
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
              <h1 className="hidden print:block">{localTitle || title}</h1>
              {offlineFallback ? (
                <div className="noter-print-body"><ReadOnlyDocument ast={offlineFallback} /></div>
              ) : token && !hasSyncedBody && !isSynced ? (
                <p className="py-3 text-sm text-ink-muted" role="status">
                  {isOnline ? '正在同步正文…' : '本机没有可显示的离线正文。'}
                </p>
              ) : <EditorContent editor={editor} className="noter-print-body" />}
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
                    openInsertMenu(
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
              onSelectDoc={onSelectDoc}
              onOpenTemplates={canCreateSubpages && onOpenTemplates ? () => onOpenTemplates(docId) : undefined}
              canCreateSubpages={canCreateSubpages}
            />

            <RelatedTagDocs
              docId={docId}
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
                    <ChevronLeft
                      size={15}
                      className="shrink-0 text-ink-subtle transition-transform group-hover:-translate-x-0.5 group-hover:text-accent"
                    />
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
                    <ChevronRight
                      size={15}
                      className="shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                    />
                  </button>
                )}
              </nav>
            )}

            {(canComment || docComments.length > 0) && (
              <DocumentQASection
                docId={docId}
                comments={docComments}
                effectivePermission={effectivePerm}
                currentUserId={myUserId}
                isLocked={isLocked}
                canComment={canComment}
                onCreateComment={handleCreateDocComment}
                onAddReply={(parentId, content) => handleAddInlineReply(parentId, content)}
                onToggleResolve={handleToggleResolveInline}
                onDeleteComment={handleDeleteInlineComment}
                onJumpToAnchor={scrollToCommentAnchor}
              />
            )}
          </div>
        </div>

        <DocumentOutline
          editor={editor}
          isOpen={isOutlineOpen && !isFocusMode}
          docId={docId}
          docTitle={localTitle || title}
          isLocked={isLocked}
          canEdit={!isEditorReadOnly}
          canCreateSubpages={canCreateSubpages}
          canCreateSnapshot={token ? canSwitchReadMode : !isEditorReadOnly}
          canComment={canComment}
          effectivePermission={effectivePerm}
          currentUserId={myUserId}
          canViewHistory={canViewHistory}
          activeTab={inspectorTab}
          onTabChange={setActiveInspector}
          watermarkEnabled={watermarkEnabled}
          onToggleWatermark={setWatermarkEnabled}
          onExportMarkdown={() => onExport?.('markdown')}
          pendingQuote={selectedCommentRange?.text}
          onClearPendingQuote={() => setSelectedCommentRange(null)}
          onCreateCommentWithMark={handleCreateInlineComment}
          onSelectDoc={onSelectDoc}
          onCreateSubpage={canCreateSubpages ? onCreateSubpage : undefined}
          onNavigateHome={onNavigateHome}
          onOpenVersionSheet={(verId, showDiff) => onOpenVersions?.(verId, showDiff)}
          showPageOutline={false}
          onOpen={toggleOutline}
          onClose={() => {
            setActiveInspector(null);
            onDismissRequestedInspectorTab?.();
          }}
          scrollContainerRef={canvasScrollRef}
        />
      </div>

      {showSlashMenu && slashMenuPos && !isEditorReadOnly && (
        <SlashMenu
          commands={tablePickerOnly ? (slashCommands.find((command) => command.id === 'table')?.children ?? []) : filteredSlashCommands}
          selectedIndex={selectedSlashIndex}
          activeSubIndex={subSlashIndex}
          position={slashMenuPos}
          query={slashQuery}
          onSelect={executeSlashCommand}
          onDismiss={dismissSlashMenu}
          title={tablePickerOnly ? '基础表格尺寸' : undefined}
          onHoverIndex={setSelectedSlashIndex}
          onHoverSubIndex={setSubSlashIndex}
        />
      )}

      <BubbleToolbar
        editor={editor}
        readOnly={isEditorReadOnly}
        onStartInlineComment={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openSelectionDiscussion();
        }}
      />

      {hoveredCodePre && (
        <button
          type="button"
          aria-label="复制代码块"
          style={{
            position: 'fixed',
            top: `${hoveredCodePre.top}px`,
            right: `${hoveredCodePre.right}px`,
            zIndex: 40,
          }}
          onClick={async () => {
            const copied = await copyTextToClipboard(hoveredCodePre.code);
            if (!copied) {
              toast.error('复制代码失败，请手动全选复制');
              return;
            }
            setCopiedCodeSuccess(true);
            setTimeout(() => setCopiedCodeSuccess(false), COPY_FEEDBACK_DURATION_MS);
          }}
          className="code-floating-copy-btn px-2.5 py-1 rounded-md bg-surface/95 hover:bg-hover text-ink text-xs font-mono shadow-ambient border border-line-strong backdrop-blur-sm flex items-center gap-1.5 transition-colors"
        >
          {copiedCodeSuccess ? (
            <span className="text-status-ready font-sans font-medium">已复制 ✓</span>
          ) : (
            <>
              <Code size={12} className="text-ink-subtle" />
              <span>复制代码</span>
            </>
          )}
        </button>
      )}

      <input
        type="file"
        ref={fileInputRef}
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        type="file"
        ref={mdImportInputRef}
        accept=".md,.markdown,text/markdown"
        className="hidden"
        onChange={handleImportMarkdown}
      />

      {activeCommentId && activeCommentPos && (() => {
        const activeComment = docComments.find(
          (c) => c.anchorMarkId === activeCommentId || c.id === activeCommentId,
        );
        const isActiveAuthor = Boolean(
          myUserId && activeComment?.authorId && activeComment.authorId === myUserId,
        );
        const allowResolveActive = canResolveComment(effectivePerm, isActiveAuthor, false);
        const allowDeleteActive = isAtLeastEdit(effectivePerm) || isActiveAuthor;
        return (
          <InlineCommentThreadCard
            cardRef={commentThreadCardRef}
            position={activeCommentPos}
            comment={activeComment}
            isEditorReadOnly={isEditorReadOnly}
            canComment={canComment}
            canResolve={allowResolveActive}
            canDelete={allowDeleteActive}
            replyText={activeReplyText}
            onChangeReplyText={setActiveReplyText}
            onAddReply={(commentId) => void handleAddInlineReply(commentId)}
            onToggleResolve={(commentId) => void handleToggleResolveInline(commentId)}
            onDelete={(commentId, anchorMarkId) =>
              void handleDeleteInlineComment(commentId, anchorMarkId)
            }
            onClose={() => setActiveCommentId(null)}
          />
        );
      })()}
      <Dialog open={saveTemplateOpen} onOpenChange={(open) => !savingTemplate && setSaveTemplateOpen(open)}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <div className="border-b border-line bg-surface px-5 py-4 pr-10">
            <DialogTitle className="text-sm font-semibold text-ink">存为空间模板</DialogTitle>
            <DialogDescription className="mt-1 text-xs text-ink-muted">
              {kbStore.isOnline()
                ? '使用已保存的正文创建独立空间模板。空间成员可使用模板，打开来源页仍需原文档权限。请确认正文适合在此空间复用。'
                : '将当前正文保存为仅此浏览器可用的体验模板。'}
            </DialogDescription>
          </div>
          <form onSubmit={handleSaveAsTemplateSubmit} className="space-y-3.5 p-5">
            <div className="space-y-1.5">
              <label htmlFor="save-tpl-title" className="block text-xs font-medium text-ink-muted">
                模板名称
              </label>
              <Input
                id="save-tpl-title"
                type="text"
                maxLength={80}
                value={templateTitle}
                onChange={(e) => setTemplateTitle(e.target.value)}
                placeholder="输入模板名称"
                disabled={savingTemplate}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="save-tpl-category" className="block text-xs font-medium text-ink-muted">
                模板分类
              </label>
              <select
                id="save-tpl-category"
                value={templateCategory}
                onChange={(e) => setTemplateCategory(e.target.value)}
                disabled={savingTemplate}
                className="nt-input h-9 w-full px-2.5 text-xs"
              >
                {SAVE_TEMPLATE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="save-tpl-desc" className="block text-xs font-medium text-ink-muted">
                适用场景描述（可选）
              </label>
              <textarea
                id="save-tpl-desc"
                rows={2}
                maxLength={240}
                value={templateDescription}
                onChange={(e) => setTemplateDescription(e.target.value)}
                placeholder="简要说明何时使用该模板及包含的章节结构"
                disabled={savingTemplate}
                className="nt-input w-full resize-none px-2.5 py-2 text-xs"
              />
            </div>

            {saveTemplateError && (
              <p role="alert" className="rounded border border-accent-border bg-accent-soft px-3 py-1.5 text-xs text-accent">
                {saveTemplateError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={savingTemplate}
                onClick={() => setSaveTemplateOpen(false)}
              >
                取消
              </Button>
              <Button type="submit" variant="accent" size="sm" disabled={savingTemplate}>
                {savingTemplate ? '保存中…' : '保存为空间模板'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
