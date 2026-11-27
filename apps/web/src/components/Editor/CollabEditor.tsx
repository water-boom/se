import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { IndexeddbPersistence } from 'y-indexeddb';
import MarkdownIt from 'markdown-it';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { Code } from 'lucide-react';
import { toast } from 'sonner';
import { CommentDto, DocPermission, UserRole } from '@syncnote/shared';
import { kbStore, LockState, BreadcrumbItem, TagItem } from '../../services/knowledgeBaseStore';
import { apiClient, ApiRequestError } from '../../services/apiClient';
import { CalloutType } from './extensions/CalloutExtension';
import { buildContentExtensions } from './extensions';
import { DocumentOutline, InspectorTab } from '../Outline/DocumentOutline';
import { markdownToHtml } from './markdownToHtml';
import { DocumentMetaBar } from './DocumentMetaBar';
import { SlashMenu, SlashCommandItem } from './SlashMenu';
import { BubbleToolbar } from './BubbleToolbar';
import { BlockDragHandle } from './BlockDragHandle';
import { getTopLevelBlockRanges } from './blockReorder';
import { EditorHeader } from './EditorHeader';
import { FormattingToolbar } from './FormattingToolbar';
import { InlineCommentThreadCard } from './InlineCommentPopover';
import { buildSlashCommands, flattenSlashCommands } from './slashCommands';
import { useTheme } from '../../stores/themeStore';
import { CoverPlateArt, COVER_PLATE_OPTIONS } from './coverPlates';

export { markdownToHtml };
export type { SlashCommandItem };

const PROVIDER_RETRY_DELAY_MS = 2000;
const ATTACHMENT_REFRESH_INTERVAL_MS = 8 * 60 * 1000;
const COPY_FEEDBACK_DURATION_MS = 1500;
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
  isFavorite?: boolean;
  workspaceName?: string;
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
  onExport?: (format: 'markdown' | 'html' | 'pdf' | 'docx') => void;
  commentCount?: number;
  onSelectDoc?: (docId: string) => void;
  onNavigateHome?: () => void;
  onOpenSearch?: () => void;
}

const defaultWsUrl =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_COLLAB_WS_URL) ||
  (typeof window !== 'undefined'
    ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.hostname}:1234`
    : 'ws://localhost:1234');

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
  isFavorite = false,
  workspaceName = '团队空间',
  isSidebarOpen = true,
  isFocusMode = false,
  onToggleSidebar,
  onToggleFocusMode,
  onToggleFavorite,
  onTitleChange,
  onOpenShare,
  onOpenVersions,
  onOpenComments: _onOpenComments,
  onOpenAudit,
  onOpenAttachments,
  onExport,
  commentCount: _commentCount = 0,
  onSelectDoc,
  onNavigateHome,
  onOpenSearch,
}) => {
  const [internalYdoc, setInternalYdoc] = useState(() => externalDoc || new Y.Doc());
  const [serverReadOnly, setServerReadOnly] = useState(false);
  const [docEffectivePerm, setDocEffectivePerm] = useState<DocPermission | null>(null);
  const localDraft = useRef<IndexeddbPersistence | null>(null);
  const [activeUsers, setActiveUsers] = useState<CollabUser[]>([]);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isSynced, setIsSynced] = useState<boolean>(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const savedVector = useRef<number[] | null>(null);

  useEffect(() => {
    savedVector.current = null;
    const changed = () => {
      const local = Y.encodeStateVector(internalYdoc);
      const ack = savedVector.current;
      setIsSaving(
        !ack || local.length !== ack.length || local.some((byte, index) => byte !== ack[index]),
      );
    };
    internalYdoc.on('update', changed);
    return () => internalYdoc.off('update', changed);
  }, [internalYdoc]);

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

  useEffect(() => {
    const syncStore = () => {
      setBreadcrumbs(kbStore.getBreadcrumbTrail(docId));
      setWorkspaceTags([...kbStore.getTags()]);
      setAttachedTagIds([...(kbStore.findDoc(docId)?.tags || [])]);
    };
    syncStore();
    return kbStore.subscribe(syncStore);
  }, [docId]);

  const [lockState, setLockState] = useState<LockState>(() => kbStore.getLockState(docId));
  const [lockPopoverOpen, setLockPopoverOpen] = useState(false);

  const [showSlashMenu, setShowSlashMenu] = useState(false);
  const [slashMenuPos, setSlashMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [slashQuery, setSlashQuery] = useState('');
  const [slashStartPos, setSlashStartPos] = useState<number | null>(null);
  const [selectedSlashIndex, setSelectedSlashIndex] = useState(0);
  const [subSlashIndex, setSubSlashIndex] = useState<number | null>(null);
  const [isPlainEmptyParagraph, setIsPlainEmptyParagraph] = useState(true);
  const [isOutlineOpen, setIsOutlineOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 1024,
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('outline');
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const canvasScrollRef = useRef<HTMLDivElement>(null);

  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mdImportInputRef = useRef<HTMLInputElement>(null);

  const [hoveredCodePre, setHoveredCodePre] = useState<{
    top: number;
    right: number;
    code: string;
  } | null>(null);
  const [copiedCodeSuccess, setCopiedCodeSuccess] = useState(false);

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

  useEffect(() => {
    const ymeta = internalYdoc.getMap('metadata');
    const yIcon = ymeta.get('icon') as string | undefined;
    const yCover = ymeta.get('cover') as string | undefined | null;
    const yTitle = ymeta.get('title') as string | undefined;

    if (yIcon && yIcon !== docEmoji) {
      setDocEmoji(yIcon);
      kbStore.updateDocMeta(docId, { icon: yIcon });
    } else if (!yIcon) {
      const docNode = kbStore.findDoc(docId);
      if (docNode?.icon) ymeta.set('icon', docNode.icon);
    }

    if (yCover !== undefined && yCover !== coverGradient) {
      setCoverGradient(yCover);
      kbStore.updateDocMeta(docId, { cover: yCover });
    } else if (yCover === undefined) {
      const docNode = kbStore.findDoc(docId);
      if (docNode?.cover) ymeta.set('cover', docNode.cover);
    }

    if (yTitle && yTitle !== title && !titleFocused.current) {
      setLocalTitle(yTitle);
      onTitleChange?.(yTitle);
    }

    const observer = (event: Y.YMapEvent<any>) => {
      if (event.keysChanged.has('icon')) {
        const newIcon = (ymeta.get('icon') as string) || '📄';
        setDocEmoji(newIcon);
        kbStore.updateDocMeta(docId, { icon: newIcon });
      }
      if (event.keysChanged.has('cover')) {
        const newCover = (ymeta.get('cover') as string | null) || null;
        setCoverGradient(newCover);
        kbStore.updateDocMeta(docId, { cover: newCover });
      }
      if (event.keysChanged.has('title')) {
        const newTitle = ymeta.get('title') as string;
        if (newTitle !== undefined && !titleFocused.current) {
          setLocalTitle(newTitle);
          onTitleChange?.(newTitle);
        }
      }
    };

    ymeta.observe(observer);
    return () => ymeta.unobserve(observer);
  }, [internalYdoc, docId]);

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

  useEffect(() => {
    if (externalProvider) {
      setProvider(externalProvider);
      return;
    }
    if (!token) {
      setProvider(null);
      setIsConnected(false);
      setIsSynced(true);
      return;
    }

    let stopped = false;
    let p: HocuspocusProvider | undefined;
    let cache: IndexeddbPersistence | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const boot = () => {
      void apiClient
        .getDocument(docId)
        .then(async (record) => {
          if (stopped) return;
          setDocEffectivePerm(record.effectivePermission);
          if (record.isLocked) {
            kbStore.applyLockEvent(docId, {
              type: 'DOC_LOCKED',
              lockedBy: record.lockedBy || undefined,
              username: record.lockedByName || undefined,
              lockedAt: record.lockedAt || undefined,
              lockReason: record.lockReason ?? null,
            });
          } else {
            kbStore.applyLockEvent(docId, { type: 'DOC_UNLOCKED' });
          }

          const revision = record.collabRevision || 'initial';
          if (typeof indexedDB !== 'undefined') {
            cache = new IndexeddbPersistence(
              `syncnote-draft:${currentUser.id || 'user'}:${docId}:${revision}`,
              internalYdoc,
            );
            localDraft.current = cache;
            await cache.whenSynced;
            if (stopped) return;
          }

          p = new HocuspocusProvider({
            url: serverUrl,
            name: docId,
            token: JSON.stringify({ accessToken: token, revision }),
            document: internalYdoc,
            onAuthenticated: ({ scope }) => setServerReadOnly(scope === 'readonly'),
            onAuthenticationFailed: ({ reason }) => {
              setIsSynced(false);
              if (reason === 'DOCUMENT_RESTORED') {
                p?.destroy();
                if (cache) void cache.clearData().then(() => { if (!stopped) setInternalYdoc(new Y.Doc()); });
                else if (!stopped) setInternalYdoc(new Y.Doc());
              }
            },
            onConnect: () => setIsConnected(true),
            onDisconnect: () => {
              setIsConnected(false);
              setIsSynced(false);
            },
            onClose: () => {
              setIsConnected(false);
              setIsSynced(false);
            },
          });
          if (!stopped) {
            setProvider(p);
            setSaveFailed(false);
          }
        })
        .catch((error) => {
          if (stopped) return;
          setIsSynced(false);
          setSaveFailed(true);
          if (error instanceof ApiRequestError && error.status < 500) return;
          void cache?.destroy();
          cache = undefined;
          retryTimer = setTimeout(boot, PROVIDER_RETRY_DELAY_MS);
        });
    };

    boot();
    return () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      p?.destroy();
      void cache?.destroy();
    };
  }, [docId, token, serverUrl, internalYdoc, externalProvider]);

  useEffect(() => {
    if (!provider) return;
    const handleSynced = ({ state }: { state: boolean }) => setIsSynced(state);
    const handleDisconnect = () => setIsSynced(false);
    const handleStateless = ({ payload }: { payload: string }) => {
      try {
        const message = JSON.parse(payload);
        if (message.type === 'DOCUMENT_SAVE_FAILED') setSaveFailed(true);
        if (message.type === 'DOCUMENT_SAVE_RECOVERED') setSaveFailed(false);
        if (message.type === 'DOCUMENT_SAVED' && Array.isArray(message.stateVector)) {
          savedVector.current = message.stateVector;
          const local = Y.encodeStateVector(internalYdoc);
          setIsSaving(
            local.length !== message.stateVector.length ||
              local.some((byte, index) => byte !== message.stateVector[index]),
          );
        }
        if (message.type === 'DOC_LOCKED' || message.type === 'DOC_UNLOCKED') {
          kbStore.applyLockEvent(docId, message);
        }
        if (message.type === 'DOCUMENT_ACCESS') setServerReadOnly(message.readOnly);
        if (message.type === 'VERSION_RESTORED_RESET') {
          setIsSynced(false);
          provider.destroy();
          if (localDraft.current) void localDraft.current.clearData().then(() => setInternalYdoc(new Y.Doc()));
          else setInternalYdoc(new Y.Doc());
        }
      } catch {
        // Ignore unrelated stateless messages.
      }
    };
    setIsSynced(provider.isSynced);
    provider.on('synced', handleSynced);
    provider.on('disconnect', handleDisconnect);
    provider.on('stateless', handleStateless);
    return () => {
      provider.off('synced', handleSynced);
      provider.off('disconnect', handleDisconnect);
      provider.off('stateless', handleStateless);
    };
  }, [provider, docId, internalYdoc]);

  useEffect(() => {
    if (!provider || !provider.awareness) return;
    provider.setAwarenessField('user', currentUser);

    const updateUsers = () => {
      if (!provider.awareness) return;
      const states = Array.from(provider.awareness.getStates().values());
      const users = states.map((s: any) => s.user).filter(Boolean) as CollabUser[];
      setActiveUsers(users);
    };

    provider.awareness.on('change', updateUsers);
    updateUsers();

    return () => {
      provider.awareness?.off('change', updateUsers);
    };
  }, [provider, currentUser]);

  const myUserId = currentUser.id || apiClient.getCurrentUser()?.id || 'user-current';
  const effectivePerm =
    docEffectivePerm ||
    (currentUserRole === UserRole.VIEWER ? DocPermission.READ : DocPermission.EDIT);
  const canViewHistory =
    effectivePerm === DocPermission.EDIT ||
    effectivePerm === DocPermission.ADMIN ||
    effectivePerm === DocPermission.OWNER;

  const isLocked = Boolean(lockState.isLocked);
  const isLockedByMe =
    isLocked &&
    (lockState.lockedBy === myUserId ||
      lockState.lockedBy === 'user-current' ||
      (apiClient.getCurrentUser()?.id && lockState.lockedBy === apiClient.getCurrentUser()?.id));
  const canUnlock =
    isLocked &&
    (isLockedByMe || currentUserRole === UserRole.OWNER || currentUserRole === UserRole.ADMIN);

  // 定稿治理锁：锁定后全员只读（包括加锁本人），解锁后恢复协作编辑
  const isEditorReadOnly =
    forceReadOnly ||
    serverReadOnly ||
    !canViewHistory ||
    isLocked ||
    (token ? !isSynced : false);

  const [charCount, setCharCount] = useState<number>(0);
  const [showFormattingBar, setShowFormattingBar] = useState(false);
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

  useEffect(() => {
    const handleScroll = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[data-slash-menu="true"]')) {
        return;
      }
      setShowSlashMenu(false);
    };
    window.addEventListener('scroll', handleScroll, true);
    return () => window.removeEventListener('scroll', handleScroll, true);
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
              setShowSlashMenu(false);
              setSlashQuery('');
              setSlashStartPos(null);
            }
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: ed }) => {
        setCharCount(ed.state.doc.textContent.length);
        const text = ed.getText();
        if (text !== undefined) kbStore.updateContentMd(docId, text);

        const { from } = ed.state.selection;
        const resolved = ed.state.doc.resolve(from);
        const lineStart = resolved.start();
        const textBefore = ed.state.doc.textBetween(lineStart, from, '\n', '\0');
        const lastSlashIndex = textBefore.lastIndexOf('/');
        if (lastSlashIndex !== -1) {
          const query = textBefore.slice(lastSlashIndex + 1);
          if (!/\s/.test(query)) {
            const slashPos = lineStart + lastSlashIndex;
            setSlashStartPos(slashPos);
            setSlashQuery(query);

            const domSelection = window.getSelection();
            if (domSelection && domSelection.rangeCount > 0) {
              const rect = domSelection.getRangeAt(0).getBoundingClientRect();
              if (rect && rect.top > 0) {
                const spaceBelow = window.innerHeight - rect.bottom;
                const menuH = 340;
                const top =
                  spaceBelow >= 240
                    ? rect.bottom + 8
                    : Math.max(60, Math.min(rect.bottom + 8, window.innerHeight - menuH - 12));
                setSlashMenuPos({
                  top,
                  left: Math.min(window.innerWidth - 290, Math.max(20, rect.left)),
                });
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

  const slashCommands: SlashCommandItem[] = useMemo(
    () => buildSlashCommands(editor, () => fileInputRef.current?.click()),
    [editor],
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
  }, [slashQuery]);

  const executeSlashCommand = useCallback(
    (action: () => void) => {
      if (!editor) return;
      const { from } = editor.state.selection;
      const deleteFrom = slashStartPos !== null ? slashStartPos : Math.max(0, from - 1);
      editor.commands.deleteRange({ from: deleteFrom, to: from });
      action();
      setShowSlashMenu(false);
      setSlashQuery('');
      setSlashStartPos(null);
      setSubSlashIndex(null);
    },
    [editor, slashStartPos],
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
    if (!editor || !isSynced) return;
    let stopped = false;
    const refresh = async () => {
      const images: Array<{ pos: number; id: string }> = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'image' && node.attrs.attachmentId) {
          images.push({ pos, id: node.attrs.attachmentId });
        }
      });
      for (const image of images) {
        try {
          const result = await apiClient.getAttachmentDownloadUrl(image.id);
          if (stopped || editor.isDestroyed) return;
          const node = editor.state.doc.nodeAt(image.pos);
          if (node?.attrs.attachmentId === image.id && node.attrs.src !== result.downloadUrl) {
            editor.view.dispatch(
              editor.state.tr.setNodeMarkup(image.pos, undefined, {
                ...node.attrs,
                src: result.downloadUrl,
              }),
            );
          }
        } catch {
          // Preserve existing preview
        }
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), ATTACHMENT_REFRESH_INTERVAL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [editor, docId, isSynced]);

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
    if (!editor || token || externalProvider || provider) return;
    if (seededYdocsRef.current.has(internalYdoc)) return;
    if (editor.state.doc.textContent.trim().length > 0) {
      seededYdocsRef.current.add(internalYdoc);
      return;
    }
    const docNode = kbStore.findDoc(docId);
    const md = docNode?.contentMd?.trim();
    if (!md) return;
    seededYdocsRef.current.add(internalYdoc);
    try {
      const html = mdImporter.render(md);
      editor.commands.setContent(html, { emitUpdate: false });
      setCharCount(editor.state.doc.textContent.length);
    } catch {
      // Ignore malformed demo markdown fallback
    }
  }, [editor, docId, internalYdoc, token, externalProvider, provider]);

  const handleLockConfirm = async (e?: React.FormEvent) => {
    e?.preventDefault();
    try {
      await kbStore.acquireLock(docId, myUserId, currentUser.name);
      setLockState({ ...kbStore.getLockState(docId) });
      setLockPopoverOpen(false);
      toast.success('已开启定稿治理锁定');
    } catch (error) {
      toast.error(`定稿锁定失败：${error instanceof Error ? error.message : '请稍后重试'}`);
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
    const pre = target.closest('pre');
    if (pre && pre.closest('.ProseMirror')) {
      const rect = pre.getBoundingClientRect();
      const codeEl = pre.querySelector('code');
      setHoveredCodePre({
        top: rect.top + 8,
        right: window.innerWidth - rect.right + 8,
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
          top: rect.bottom + 8,
          left: Math.max(20, Math.min(window.innerWidth - 340, rect.left)),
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

  const handleImageUpload = async (file: File | Blob, customName?: string) => {
    if (!editor || isEditorReadOnly) return;
    const wsId = kbStore.getActiveWorkspace()?.id || 'ws-default';
    setIsUploadingImage(true);
    setUploadError(null);
    try {
      const res = await apiClient.uploadImagePipeline(file, wsId, docId, customName);
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'image',
          attrs: { src: res.fileUrl, alt: res.filename, attachmentId: res.attachmentId },
        })
        .run();
    } catch (err: any) {
      setUploadError(err?.message || '图片上传失败，请重试');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleImageUpload(file);
      e.target.value = '';
    }
  };

  const handleCreateInlineComment = async (content: string) => {
    if (!content.trim() || !selectedCommentRange || !editor) return;
    const anchorMarkId = `comment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const { from, to } = selectedCommentRange;

    editor
      .chain()
      .focus()
      .setTextSelection({ from, to })
      .setComment({ commentId: anchorMarkId, isResolved: false })
      .run();

    try {
      const created = await kbStore.addComment(docId, content.trim(), anchorMarkId);
      setDocComments((prev) =>
        prev.some((c) => c.anchorMarkId === anchorMarkId || c.id === created.id)
          ? prev
          : [...prev, created],
      );
    } catch {
      // Fallback already persisted inside kbStore
    }
    setSelectedCommentRange(null);
  };

  const handleToggleResolveInline = async (commentId: string) => {
    try {
      await kbStore.toggleResolveComment(docId, commentId);
    } catch {}
    setDocComments((prev) =>
      prev.map((c) =>
        c.id === commentId || c.anchorMarkId === commentId ? { ...c, isResolved: !c.isResolved } : c,
      ),
    );
  };

  const handleAddInlineReply = async (parentCommentId: string) => {
    if (!activeReplyText.trim()) return;
    try {
      await kbStore.addReply(docId, parentCommentId, activeReplyText.trim());
    } catch {}
    const newReply: CommentDto = {
      id: `reply-${Date.now()}`,
      docId,
      parentId: parentCommentId,
      anchorMarkId: null,
      content: activeReplyText.trim(),
      isResolved: false,
      authorId: apiClient.getCurrentUser()?.id || 'local-user',
      authorName: apiClient.getCurrentUser()?.username || '本地用户',
      authorAvatar: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setDocComments((prev) =>
      prev.map((c) =>
        c.id === parentCommentId || c.anchorMarkId === parentCommentId
          ? { ...c, replies: [...(c.replies || []), newReply] }
          : c,
      ),
    );
    setActiveReplyText('');
  };

  const handleDeleteInlineComment = async (commentId: string, anchorMarkId?: string | null) => {
    try {
      await kbStore.deleteComment(docId, commentId);
    } catch {}
    setDocComments((prev) =>
      prev.filter((c) => c.id !== commentId && c.anchorMarkId !== commentId),
    );
    setActiveCommentId(null);
    setActiveCommentPos(null);
    if (anchorMarkId) {
      document
        .querySelectorAll(`[data-comment-id="${anchorMarkId}"]`)
        .forEach((el) => el.classList.remove('syncnote-comment-mark', 'resolved'));
    }
  };

  const watermarkDataUri = useMemo(() => {
    if (!watermarkEnabled) return '';
    const fill = resolvedTheme === 'dark' ? 'rgba(242,239,233,0.045)' : 'rgba(25,25,24,0.045)';
    const label = `Noter · ${currentUser.name || 'Internal'}`;
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='320' height='210'><text x='50%' y='50%' fill='${fill}' font-family='monospace' font-size='11' letter-spacing='1.5' text-anchor='middle' transform='rotate(-26 160 105)'>${label}</text></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }, [watermarkEnabled, resolvedTheme, currentUser.name]);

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
    <div className="sn-editor-shell flex flex-col h-full bg-[var(--nt-canvas)] relative select-text">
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
        docEmoji={docEmoji}
        localTitle={localTitle}
        workspaceName={workspaceName}
        breadcrumbs={breadcrumbs}
        isSidebarOpen={isSidebarOpen}
        isFocusMode={isFocusMode}
        isFullWidth={isFullWidth}
        showFormattingBar={showFormattingBar}
        isOutlineOpen={isOutlineOpen}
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
        isFavorite={isFavorite}
        lockPopoverOpen={lockPopoverOpen}
        onToggleSidebar={onToggleSidebar}
        onNavigateHome={onNavigateHome}
        onSelectDoc={onSelectDoc}
        onOpenSearch={onOpenSearch}
        onToggleLockPopover={(e) => {
          e?.stopPropagation();
          setLockPopoverOpen((prev) => !prev);
        }}
        onLockConfirm={handleLockConfirm}
        onCloseLockPopover={() => setLockPopoverOpen(false)}
        onUnlock={() => void handleUnlock()}
        onOpenShare={onOpenShare}
        onToggleFavorite={onToggleFavorite}
        onToggleFormattingBar={() => setShowFormattingBar((prev) => !prev)}
        onToggleFullWidth={toggleFullWidth}
        onToggleFocusMode={onToggleFocusMode}
        onToggleTheme={toggleTheme}
        onToggleOutline={() => setIsOutlineOpen((prev) => !prev)}
        onExport={onExport}
        onOpenAudit={onOpenAudit}
        onOpenAttachments={onOpenAttachments}
        onTriggerImportMarkdown={() => mdImportInputRef.current?.click()}
      />

      {!isEditorReadOnly && showFormattingBar && (
        <FormattingToolbar
          editor={editor}
          isUploadingImage={isUploadingImage}
          onTriggerImageUpload={() => fileInputRef.current?.click()}
        />
      )}

      {/* 3. Main Canvas & Outline */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        <div ref={canvasScrollRef} className="flex-1 overflow-y-auto w-full relative">
          <BlockDragHandle
            editor={editor}
            scrollContainerRef={canvasScrollRef}
            readOnly={isEditorReadOnly}
            onInsertBlockAfter={(blockIndex, anchorRect) => {
              const ranges = getTopLevelBlockRanges(editor.state.doc);
              const block = ranges[blockIndex];
              if (!block) return;
              const insertPos = block.pos + block.node.nodeSize;
              editor.chain().focus().insertContentAt(insertPos, { type: 'paragraph' }).setTextSelection(insertPos + 1).run();
              setSlashStartPos(insertPos + 1);
              setSlashQuery('');
              setSlashMenuPos({
                top: Math.min(window.innerHeight - 320, anchorRect.bottom + 8),
                left: Math.min(window.innerWidth - 270, anchorRect.right + 16),
              });
              setShowSlashMenu(true);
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

          {isUploadingImage && (
            <div className="bg-[var(--nt-accent-soft)] border-b border-[var(--nt-accent-border)] px-8 py-2 text-xs text-[var(--nt-ink)] flex items-center gap-2">
              <div className="w-3.5 h-3.5 border-2 border-[var(--nt-accent)] border-t-transparent rounded-full animate-spin" />
              <span>正在通过 MinIO S3 上传图片（SHA-256 去重）…</span>
            </div>
          )}
          {uploadError && (
            <div className="bg-[var(--nt-accent-soft)] border-b border-[var(--nt-accent-border)] px-8 py-2 text-xs text-[var(--nt-accent)] flex items-center justify-between">
              <span>图片上传异常：{uploadError}</span>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                className="font-bold px-1 hover:opacity-75"
              >
                ×
              </button>
            </div>
          )}

          <div
            className={`sn-editor-canvas pl-14 pr-6 sm:pl-14 sm:pr-10 md:px-14 py-9 mx-auto w-full transition-[max-width] duration-200 ${
              isFullWidth ? 'max-w-[1040px]' : 'max-w-[740px]'
            }`}
            onPaste={(e) => {
              if (isEditorReadOnly) return;
              const items = e.clipboardData?.items;
              if (!items) return;
              for (let i = 0; i < items.length; i++) {
                if (items[i].type.startsWith('image/')) {
                  const file = items[i].getAsFile();
                  if (file) {
                    e.preventDefault();
                    void handleImageUpload(file, `pasted-image-${Date.now()}.png`);
                    return;
                  }
                }
              }
            }}
            onDragOver={(e) => {
              if (!isEditorReadOnly && e.dataTransfer?.types?.includes('Files')) e.preventDefault();
            }}
            onDrop={(e) => {
              if (isEditorReadOnly) return;
              const file = e.dataTransfer?.files?.[0];
              if (file && file.type.startsWith('image/')) {
                e.preventDefault();
                void handleImageUpload(file);
              }
            }}
          >
            <DocumentMetaBar
              docEmoji={docEmoji}
              coverGradient={coverGradient}
              localTitle={localTitle}
              isEditorReadOnly={isEditorReadOnly}
              charCount={charCount}
              isConnected={isConnected}
              isSynced={isSynced}
              lockState={lockState}
              canUnlock={canUnlock}
              workspaceTags={workspaceTags}
              attachedTagIds={attachedTagIds}
              ownerName={currentUser.name}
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
              onDetachTag={(tagId) => kbStore.detachTag(docId, tagId)}
              onUnlock={() => void handleUnlock()}
            />

            <div
              className="relative min-h-[220px] pb-4"
              onMouseMove={handleEditorMouseMove}
              onClick={handleEditorClick}
            >
              {!isEditorReadOnly && isPlainEmptyParagraph && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-[0.45rem] select-none text-[15.5px] leading-[1.82] text-ink-subtle/75"
                >
                  输入正文，或在行首键入 “/” 呼出排版指令…
                </span>
              )}
              <EditorContent editor={editor} />
            </div>
          </div>
        </div>

        <DocumentOutline
          editor={editor}
          isOpen={isOutlineOpen && !isFocusMode}
          docId={docId}
          docTitle={localTitle || title}
          isLocked={isLocked}
          canEdit={!isEditorReadOnly}
          canViewHistory={canViewHistory}
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          watermarkEnabled={watermarkEnabled}
          onToggleWatermark={setWatermarkEnabled}
          onExportMarkdown={() => onExport?.('markdown')}
          pendingQuote={selectedCommentRange?.text}
          onClearPendingQuote={() => setSelectedCommentRange(null)}
          onCreateCommentWithMark={handleCreateInlineComment}
          onSelectDoc={onSelectDoc}
          onNavigateHome={onNavigateHome}
          onOpenVersionSheet={(verId, showDiff) => onOpenVersions?.(verId, showDiff)}
          onOpen={() => setIsOutlineOpen(true)}
          onClose={() => setIsOutlineOpen(false)}
          scrollContainerRef={canvasScrollRef}
        />
      </div>

      {showSlashMenu && slashMenuPos && !isEditorReadOnly && (
        <SlashMenu
          commands={filteredSlashCommands}
          selectedIndex={selectedSlashIndex}
          activeSubIndex={subSlashIndex}
          position={slashMenuPos}
          query={slashQuery}
          onSelect={executeSlashCommand}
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
          const { from, to } = editor.state.selection;
          if (from === to) return;
          const selectedText = editor.state.doc.textBetween(from, to, ' ');
          setSelectedCommentRange({ from, to, text: selectedText });
          setIsOutlineOpen(true);
          setInspectorTab('comments');
        }}
      />

      {hoveredCodePre && (
        <button
          type="button"
          style={{
            position: 'fixed',
            top: `${hoveredCodePre.top + 8}px`,
            right: `${hoveredCodePre.right + 10}px`,
            zIndex: 40,
          }}
          onClick={() => {
            navigator.clipboard?.writeText(hoveredCodePre.code);
            setCopiedCodeSuccess(true);
            setTimeout(() => setCopiedCodeSuccess(false), COPY_FEEDBACK_DURATION_MS);
          }}
          className="code-floating-copy-btn px-2.5 py-1 rounded-md bg-[#2d333b]/95 hover:bg-[#373e47] text-gray-200 hover:text-white text-xs font-mono shadow-md border border-white/10 flex items-center gap-1.5 transition-all"
        >
          {copiedCodeSuccess ? (
            <span className="text-emerald-400 font-sans font-medium">已复制 ✓</span>
          ) : (
            <>
              <Code size={12} className="text-gray-400" />
              <span>复制代码</span>
            </>
          )}
        </button>
      )}

      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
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

      {activeCommentId && activeCommentPos && (
        <InlineCommentThreadCard
          cardRef={commentThreadCardRef}
          position={activeCommentPos}
          comment={docComments.find(
            (c) => c.anchorMarkId === activeCommentId || c.id === activeCommentId,
          )}
          isEditorReadOnly={isEditorReadOnly}
          replyText={activeReplyText}
          onChangeReplyText={setActiveReplyText}
          onAddReply={(commentId) => void handleAddInlineReply(commentId)}
          onToggleResolve={(commentId) => void handleToggleResolveInline(commentId)}
          onDelete={(commentId, anchorMarkId) =>
            void handleDeleteInlineComment(commentId, anchorMarkId)
          }
          onClose={() => setActiveCommentId(null)}
        />
      )}
    </div>
  );
};
