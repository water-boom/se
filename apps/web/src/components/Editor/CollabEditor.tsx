import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { IndexeddbPersistence } from 'y-indexeddb';
import { AttachmentImage } from './AttachmentImage';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import {
  Bold,
  Italic,
  Strikethrough,
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Minus,
  Lock,
  Unlock,
  Share2,
  History,
  MessageSquare,
  Download,
  AlertCircle,
  Star,
  PanelLeftClose,
  Image as ImageIcon,
  X,
  Type,
  Send,
  CheckCircle2,
  Trash2,
  ListTree,
} from 'lucide-react';
import { CommentDto } from '@syncnote/shared';
import { kbStore, LockState, BreadcrumbItem } from '../../services/knowledgeBaseStore';
import { apiClient, ApiRequestError } from '../../services/apiClient';
import { SubpageGallery } from './SubpageGallery';
import { FormulaExtension } from './FormulaExtension';
import { CalloutExtension, CalloutType } from './CalloutExtension';
import { CodeBlockExtension } from './CodeBlockExtension';
import { CommentMark } from './extensions/CommentExtension';
import { DocumentOutline } from '../Outline/DocumentOutline';
import { markdownToHtml } from './markdownToHtml';

export { markdownToHtml };

const LOCK_TICK_INTERVAL_MS = 1000;
const PROVIDER_RETRY_DELAY_MS = 2000;
const LOCK_HEARTBEAT_INTERVAL_MS = 20 * 1000;
const ATTACHMENT_REFRESH_INTERVAL_MS = 8 * 60 * 1000;
const COPY_FEEDBACK_DURATION_MS = 1500;

export interface CollabUser {
  id?: string;
  name: string;
  color: string;
  avatar?: string;
}

export interface SlashCommandItem {
  id: string;
  category: string;
  label: string;
  keywords: string[];
  icon: React.ReactNode;
  action: () => void;
}

export interface CollabEditorProps {
  docId: string;
  title: string;
  currentUser: CollabUser;
  serverUrl?: string;
  token?: string;
  ydoc?: Y.Doc;
  provider?: HocuspocusProvider;
  readOnly?: boolean;
  isFavorite?: boolean;
  workspaceName?: string;
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  onToggleFavorite?: () => void;
  onTitleChange?: (newTitle: string) => boolean | void | Promise<boolean | void>;
  onOpenShare?: () => void;
  onOpenVersions?: () => void;
  onOpenComments?: () => void;
  onExport?: (format: 'markdown' | 'html' | 'pdf' | 'docx') => void;
  commentCount?: number;
  onSelectDoc?: (docId: string) => void;
  onNavigateHome?: () => void;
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
  serverUrl = defaultWsUrl,
  token = '',
  ydoc: externalDoc,
  provider: externalProvider,
  readOnly: forceReadOnly = false,
  isFavorite = false,
  workspaceName = '团队空间',
  isSidebarOpen = true,
  onToggleSidebar,
  onToggleFavorite,
  onTitleChange,
  onOpenShare,
  onOpenVersions,
  onOpenComments,
  onExport,
  commentCount = 0,
  onSelectDoc,
  onNavigateHome,
}) => {
  const [internalYdoc, setInternalYdoc] = useState(() => externalDoc || new Y.Doc());
  const [serverReadOnly, setServerReadOnly] = useState(false);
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
      const local = Y.encodeStateVector(internalYdoc), ack = savedVector.current;
      setIsSaving(!ack || local.length !== ack.length || local.some((byte, index) => byte !== ack[index]));
    };
    internalYdoc.on('update', changed);
    return () => internalYdoc.off('update', changed);
  }, [internalYdoc]);
  const [localTitle, setLocalTitle] = useState(title);
  const titleFocused = useRef(false);
  const titleTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [docEmoji, setDocEmoji] = useState('📄');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [coverGradient, setCoverGradient] = useState<string | null>(null);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>(() =>
    kbStore.getBreadcrumbTrail(docId),
  );

  useEffect(() => {
    const updateTrail = () => {
      setBreadcrumbs(kbStore.getBreadcrumbTrail(docId));
    };
    updateTrail();
    const unsub = kbStore.subscribe(updateTrail);
    return () => unsub();
  }, [docId]);

    const [lockState, setLockState] = useState<LockState>(() => kbStore.getLockState(docId));
  const [lockRemaining, setLockRemaining] = useState<number>(0);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

    const [showSlashMenu, setShowSlashMenu] = useState(false);
  const [slashMenuPos, setSlashMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [slashQuery, setSlashQuery] = useState('');
  const [slashStartPos, setSlashStartPos] = useState<number | null>(null);
  const [selectedSlashIndex, setSelectedSlashIndex] = useState(0);
  const [isOutlineOpen, setIsOutlineOpen] = useState(false);
  const canvasScrollRef = useRef<HTMLDivElement>(null);

    const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

    const [hoveredCodePre, setHoveredCodePre] = useState<{
    top: number;
    right: number;
    code: string;
  } | null>(null);
  const [copiedCodeSuccess, setCopiedCodeSuccess] = useState(false);

    const [showCommentCreator, setShowCommentCreator] = useState(false);
  const [commentCreatorPos, setCommentCreatorPos] = useState<{ top: number; left: number } | null>(null);
  const [commentCreatorText, setCommentCreatorText] = useState('');
  const [selectedCommentRange, setSelectedCommentRange] = useState<{ from: number; to: number; text: string } | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [activeCommentPos, setActiveCommentPos] = useState<{ top: number; left: number } | null>(null);
  const [activeReplyText, setActiveReplyText] = useState('');
  const [docComments, setDocComments] = useState<CommentDto[]>(() => kbStore.getComments(docId));
  const commentCreatorRef = useRef<HTMLDivElement>(null);
  const commentThreadCardRef = useRef<HTMLDivElement>(null);

  // Sync comments from kbStore
  useEffect(() => {
    const syncComments = () => {
      setDocComments([...kbStore.getComments(docId)]);
    };
    syncComments();
    const unsub = kbStore.subscribe(syncComments);
    return () => unsub();
  }, [docId]);

  useEffect(() => {
    void kbStore.loadComments(docId);
  }, [docId]);

  // Sync document metadata (icon, cover, title) on docId change or store update
  useEffect(() => {
    const syncDocState = () => {
      const docNode = kbStore.findDoc(docId);
      if (docNode) {
        if (docNode.icon) {
          setDocEmoji(docNode.icon);
        } else {
          setDocEmoji('📄');
        }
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
    const unsub = kbStore.subscribe(syncDocState);
    return () => unsub();
  }, [docId]);

  useEffect(() => {
    if (!titleFocused.current) setLocalTitle(title);
  }, [title]);

  // Fallback auto-resizing for browsers without native field-sizing: content support (Google MWG)
  useEffect(() => {
    if (typeof CSS !== 'undefined' && CSS.supports && CSS.supports('field-sizing', 'content')) {
      return;
    }
    if (titleTextareaRef.current) {
      titleTextareaRef.current.style.height = 'auto';
      titleTextareaRef.current.style.height = `${titleTextareaRef.current.scrollHeight}px`;
    }
  }, [localTitle]);

  // Sync with Yjs metadata map for real-time collaboration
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
      if (docNode?.icon) {
        ymeta.set('icon', docNode.icon);
      }
    }

    if (yCover !== undefined && yCover !== coverGradient) {
      setCoverGradient(yCover);
      kbStore.updateDocMeta(docId, { cover: yCover });
    } else if (yCover === undefined) {
      const docNode = kbStore.findDoc(docId);
      if (docNode?.cover) {
        ymeta.set('cover', docNode.cover);
      }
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
    return () => {
      ymeta.unobserve(observer);
    };
  }, [internalYdoc, docId]);

  const handleEmojiSelect = (emoji: string) => {
    setDocEmoji(emoji);
    setShowEmojiPicker(false);
    const ymeta = internalYdoc.getMap('metadata');
    ymeta.set('icon', emoji);
    kbStore.updateDocMeta(docId, { icon: emoji });
  };

  const handleCoverSelect = (gradient: string | null) => {
    setCoverGradient(gradient);
    setShowCoverPicker(false);
    const ymeta = internalYdoc.getMap('metadata');
    if (gradient) {
      ymeta.set('cover', gradient);
    } else {
      ymeta.delete('cover');
    }
    kbStore.updateDocMeta(docId, { cover: gradient });
  };

  const handleTitleChange = (val: string) => {
    setLocalTitle(val);
    const ymeta = internalYdoc.getMap('metadata');
    ymeta.set('title', val);
  };

  // Lock status polling, countdown & store subscription
  useEffect(() => {
    const updateLock = () => {
      const state = kbStore.getLockState(docId);
      setLockState(state);
      if (state.isLocked && state.expiresAt) {
        const remaining = Math.max(0, Math.floor((state.expiresAt - Date.now()) / 1000));
        setLockRemaining(remaining);
      } else {
        setLockRemaining(0);
      }
    };
    updateLock();
    const interval = setInterval(updateLock, LOCK_TICK_INTERVAL_MS);
    const unsub = kbStore.subscribe(updateLock);
    return () => {
      clearInterval(interval);
      unsub();
    };
  }, [docId]);

    useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setExportMenuOpen(false);
      }
      if (commentCreatorRef.current && !commentCreatorRef.current.contains(target)) {
        if (!target.closest('.syncnote-bubble-toolbar') && !target.closest('.syncnote-comment-btn')) {
          setShowCommentCreator(false);
        }
      }
      if (commentThreadCardRef.current && !commentThreadCardRef.current.contains(target)) {
        if (!target.closest('.syncnote-comment-mark')) {
          setActiveCommentId(null);
        }
      }
      setShowEmojiPicker(false);
      setShowCoverPicker(false);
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
    const boot = () => { void apiClient.getDocument(docId).then(async (record) => {
      if (stopped) return;
      const revision = record.collabRevision || 'initial';
      if (typeof indexedDB !== 'undefined') {
        cache = new IndexeddbPersistence(`syncnote-draft:${currentUser.id || 'user'}:${docId}:${revision}`, internalYdoc);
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
      onDisconnect: () => { setIsConnected(false); setIsSynced(false); },
      onClose: () => { setIsConnected(false); setIsSynced(false); },
      });
      if (!stopped) { setProvider(p); setSaveFailed(false); }
    }).catch((error) => {
      if (stopped) return;
      setIsSynced(false); setSaveFailed(true);
      if (error instanceof ApiRequestError && error.status < 500) return;
      void cache?.destroy(); cache = undefined;
      retryTimer = setTimeout(boot, PROVIDER_RETRY_DELAY_MS);
    }); };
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
          setIsSaving(local.length !== message.stateVector.length || local.some((byte, index) => byte !== message.stateVector[index]));
        }
        if (message.type === 'DOC_LOCKED' || message.type === 'DOC_UNLOCKED') kbStore.applyLockEvent(docId, message);
        if (message.type === 'DOCUMENT_ACCESS') setServerReadOnly(message.readOnly);
        if (message.type === 'VERSION_RESTORED_RESET') {
          setIsSynced(false);
          provider.destroy();
          if (localDraft.current) void localDraft.current.clearData().then(() => setInternalYdoc(new Y.Doc()));
          else setInternalYdoc(new Y.Doc());
        }
      } catch { /* Ignore unrelated stateless messages. */ }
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
  }, [provider]);

  useEffect(() => {
    if (!provider || !provider.awareness) return;

    provider.setAwarenessField('user', currentUser);

    const updateUsers = () => {
      if (!provider.awareness) return;
      const states = Array.from(provider.awareness.getStates().values());
      const users = states
        .map((s: any) => s.user)
        .filter(Boolean) as CollabUser[];
      setActiveUsers(users);
    };

    provider.awareness.on('change', updateUsers);
    updateUsers();

    return () => {
      if (provider.awareness) {
        provider.awareness.off('change', updateUsers);
      }
    };
  }, [provider, currentUser]);

    const myUserId = currentUser.id || apiClient.getCurrentUser()?.id || 'user-current';
  const isLockedByMe =
    lockState.isLocked &&
    (lockState.lockedBy === myUserId ||
      lockState.lockedBy === 'user-current' ||
      (apiClient.getCurrentUser()?.id && lockState.lockedBy === apiClient.getCurrentUser()?.id));
  const isLockedByOther = lockState.isLocked && !isLockedByMe;
  const isEditorReadOnly = forceReadOnly || serverReadOnly || isLockedByOther || (token ? !isSynced : false);

    const [bubblePos, setBubblePos] = useState<{ top: number; left: number } | null>(null);
  const [isTextSelected, setIsTextSelected] = useState(false);
  const [charCount, setCharCount] = useState<number>(0);

  useEffect(() => {
    if (!isLockedByMe) return;
    const heartbeatTimer = setInterval(() => {
      void kbStore.renewLock(docId).catch((error) => console.warn('文档锁续期失败：', error));
    }, LOCK_HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(heartbeatTimer);
  }, [isLockedByMe, docId]);

    useEffect(() => {
    const handleScroll = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setIsTextSelected(false);
      }
      setShowSlashMenu(false);
    };
    window.addEventListener('scroll', handleScroll, true);
    return () => window.removeEventListener('scroll', handleScroll, true);
  }, []);

  const showSlashMenuRef = useRef(showSlashMenu);
  showSlashMenuRef.current = showSlashMenu;
  const filteredSlashCommandsRef = useRef<any[]>([]);
  const selectedSlashIndexRef = useRef(selectedSlashIndex);
  selectedSlashIndexRef.current = selectedSlashIndex;
  const executeSlashCommandRef = useRef<((action: () => void) => void) | null>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        undoRedo: false,
        codeBlock: false,
      }),
      Collaboration.configure({
        document: internalYdoc,
      }),
      ...(provider ? [CollaborationCaret.configure({ provider, user: currentUser })] : []),
      FormulaExtension,
      AttachmentImage.configure({
        inline: false,
        allowBase64: true,
      }),
      CodeBlockExtension,
      CalloutExtension,
      CommentMark,
    ],
    editable: !isEditorReadOnly,
    editorProps: {
      handleKeyDown: (_view, event) => {
        if (!showSlashMenuRef.current || filteredSlashCommandsRef.current.length === 0) {
          return false;
        }
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setSelectedSlashIndex((prev) => (prev + 1) % filteredSlashCommandsRef.current.length);
          return true;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setSelectedSlashIndex((prev) => (prev - 1 + filteredSlashCommandsRef.current.length) % filteredSlashCommandsRef.current.length);
          return true;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          const targetCmd = filteredSlashCommandsRef.current[selectedSlashIndexRef.current];
          if (targetCmd) {
            executeSlashCommandRef.current?.(targetCmd.action);
          }
          return true;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          setShowSlashMenu(false);
          setSlashQuery('');
          setSlashStartPos(null);
          return true;
        }
        return false;
      },
    },
    onSelectionUpdate: ({ editor: ed }) => {
      if (isEditorReadOnly) {
        setIsTextSelected(false);
        return;
      }
      const { from, to } = ed.state.selection;
      if (from !== to) {
        const domSelection = window.getSelection();
        if (domSelection && domSelection.rangeCount > 0) {
          const range = domSelection.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          if (rect && rect.width > 0 && rect.top > 0) {
            const BUBBLE_HEIGHT = 44;
            const HEADER_OFFSET = 92;
            let top = rect.top - BUBBLE_HEIGHT - 6;
            if (top < HEADER_OFFSET) {
              top = rect.bottom + 8;
            }
            const left = Math.max(140, Math.min(window.innerWidth - 180, rect.left + rect.width / 2));
            setBubblePos({
              top,
              left,
            });
            setIsTextSelected(true);
            return;
          }
        }
      }
      setIsTextSelected(false);
    },
    onUpdate: ({ editor: ed }) => {
      setCharCount(ed.state.doc.textContent.length);
      const text = ed.getText();
      if (text !== undefined) {
        kbStore.updateContentMd(docId, text);
      }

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
            const range = domSelection.getRangeAt(0);
            const rect = range.getBoundingClientRect();
            if (rect && rect.top > 0) {
              setSlashMenuPos({
                top: Math.min(window.innerHeight - 380, rect.bottom + 6),
                left: Math.min(window.innerWidth - 270, Math.max(20, rect.left)),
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
    },
  }, [internalYdoc, provider]);

  const slashCommands: SlashCommandItem[] = useMemo(() => [
    {
      id: 'paragraph',
      category: '基础块格式',
      label: '普通正文',
      keywords: ['text', 'p', 'paragraph', 'putong', 'zhengwen', '正文'],
      icon: <Type size={14} />,
      action: () => editor?.chain().focus().setParagraph().run(),
    },
    {
      id: 'h1',
      category: '基础块格式',
      label: '大标题 (一级)',
      keywords: ['h1', 'heading1', 'title', 'dabiaoti', '1', '标题'],
      icon: <Heading1 size={14} />,
      action: () => editor?.chain().focus().toggleHeading({ level: 1 }).run(),
    },
    {
      id: 'h2',
      category: '基础块格式',
      label: '中标题 (二级)',
      keywords: ['h2', 'heading2', 'subtitle', 'zhongbiaoti', '2'],
      icon: <Heading2 size={14} />,
      action: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      id: 'h3',
      category: '基础块格式',
      label: '小标题 (三级)',
      keywords: ['h3', 'heading3', 'xiaobiaoti', '3'],
      icon: <Heading3 size={14} />,
      action: () => editor?.chain().focus().toggleHeading({ level: 3 }).run(),
    },
    {
      id: 'bullet-list',
      category: '列表与引用',
      label: '圆点列表',
      keywords: ['ul', 'bullet', 'list', 'yuandian', 'liebiao'],
      icon: <List size={14} />,
      action: () => editor?.chain().focus().toggleBulletList().run(),
    },
    {
      id: 'ordered-list',
      category: '列表与引用',
      label: '数字序号列表',
      keywords: ['ol', 'ordered', 'number', 'shuzi', 'xuhao'],
      icon: <ListOrdered size={14} />,
      action: () => editor?.chain().focus().toggleOrderedList().run(),
    },
    {
      id: 'blockquote',
      category: '列表与引用',
      label: '引用块',
      keywords: ['quote', 'blockquote', 'yinyong'],
      icon: <Quote size={14} />,
      action: () => editor?.chain().focus().toggleBlockquote().run(),
    },
    {
      id: 'hr',
      category: '列表与引用',
      label: '水平分割线',
      keywords: ['hr', 'line', 'divider', 'fengexian'],
      icon: <Minus size={14} />,
      action: () => editor?.chain().focus().setHorizontalRule().run(),
    },
    {
      id: 'inline-math',
      category: '高级与媒体',
      label: '行内数学公式',
      keywords: ['math', 'latex', 'katex', 'gongshi', 'formula'],
      icon: <span className="font-serif italic text-xs font-semibold">ƒ</span>,
      action: () => editor?.chain().focus().insertContent('$E=mc^2$').run(),
    },
    {
      id: 'block-math',
      category: '高级与媒体',
      label: '独立段落公式',
      keywords: ['math', 'blockmath', 'display', 'katex', 'duanluo'],
      icon: <span className="font-serif italic text-xs font-semibold">∑</span>,
      action: () => editor?.chain().focus().insertContent('$$\\frac{a}{b}$$').run(),
    },
    {
      id: 'code-block',
      category: '高级与媒体',
      label: '程序代码块',
      keywords: ['code', 'codeblock', 'daima', 'chengxu', 'js', 'ts'],
      icon: <Code size={14} />,
      action: () => editor?.chain().focus().toggleCodeBlock().run(),
    },
    {
      id: 'callout-info',
      category: '提示框',
      label: '提示框 (蓝色信息)',
      keywords: ['callout', 'info', 'blue', 'tishi', 'xinxi'],
      icon: <AlertCircle size={14} className="text-blue-600" />,
      action: () => (editor?.chain().focus() as any)?.setCallout({ type: 'info' })?.run(),
    },
    {
      id: 'callout-success',
      category: '提示框',
      label: '提示框 (绿色成功)',
      keywords: ['callout', 'success', 'green', 'chenggong'],
      icon: <AlertCircle size={14} className="text-emerald-600" />,
      action: () => (editor?.chain().focus() as any)?.setCallout({ type: 'success' })?.run(),
    },
    {
      id: 'callout-warning',
      category: '提示框',
      label: '提示框 (橙色注意)',
      keywords: ['callout', 'warning', 'amber', 'orange', 'zhuyi'],
      icon: <AlertCircle size={14} className="text-amber-600" />,
      action: () => (editor?.chain().focus() as any)?.setCallout({ type: 'warning' })?.run(),
    },
    {
      id: 'callout-danger',
      category: '提示框',
      label: '提示框 (红色警示)',
      keywords: ['callout', 'danger', 'red', 'error', 'jingshi'],
      icon: <AlertCircle size={14} className="text-rose-600" />,
      action: () => (editor?.chain().focus() as any)?.setCallout({ type: 'danger' })?.run(),
    },
    {
      id: 'image-upload',
      category: '高级与媒体',
      label: '上传图片',
      keywords: ['image', 'img', 'upload', 'picture', 'tupian', 'shangchuan'],
      icon: <ImageIcon size={14} />,
      action: () => fileInputRef.current?.click(),
    },
  ], [editor]);

  const filteredSlashCommands: SlashCommandItem[] = useMemo(() => {
    if (!slashQuery.trim()) return slashCommands;
    const q = slashQuery.toLowerCase().trim();
    return slashCommands.filter(
      (cmd: SlashCommandItem) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.id.toLowerCase().includes(q) ||
        cmd.keywords.some((k: string) => k.toLowerCase().includes(q))
    );
  }, [slashCommands, slashQuery]);

  filteredSlashCommandsRef.current = filteredSlashCommands;

  useEffect(() => {
    setSelectedSlashIndex(0);
  }, [slashQuery]);

  const executeSlashCommand = useCallback((action: () => void) => {
    if (!editor) return;
    const { from } = editor.state.selection;
    const deleteFrom = slashStartPos !== null ? slashStartPos : Math.max(0, from - 1);
    editor.commands.deleteRange({ from: deleteFrom, to: from });
    action();
    setShowSlashMenu(false);
    setSlashQuery('');
    setSlashStartPos(null);
  }, [editor, slashStartPos]);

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
        if (node.type.name === 'image' && node.attrs.attachmentId) images.push({ pos, id: node.attrs.attachmentId });
      });
      for (const image of images) {
        try {
          const result = await apiClient.getAttachmentDownloadUrl(image.id);
          if (stopped || editor.isDestroyed) return;
          const node = editor.state.doc.nodeAt(image.pos);
          if (node?.attrs.attachmentId === image.id && node.attrs.src !== result.downloadUrl) {
            editor.view.dispatch(editor.state.tr.setNodeMarkup(image.pos, undefined, { ...node.attrs, src: result.downloadUrl }));
          }
        } catch { /* Preserve the existing preview when storage is temporarily unavailable. */ }
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), ATTACHMENT_REFRESH_INTERVAL_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [editor, docId, isSynced]);

  useEffect(() => {
    if (editor) {
      editor.setEditable(!isEditorReadOnly);
      setCharCount(editor.state.doc.textContent.length);
    }
  }, [editor, isEditorReadOnly]);

  const handleToggleLock = async () => {
    try {
      if (isLockedByMe) {
        await kbStore.unlock(docId, myUserId);
      } else {
        await kbStore.acquireLock(docId, myUserId, currentUser.name);
      }
      setLockState(kbStore.getLockState(docId));
    } catch (error) {
      alert(`锁操作失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };


  const handleEditorMouseMove = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const pre = target.closest('pre');
    if (pre && pre.closest('.ProseMirror')) {
      const rect = pre.getBoundingClientRect();
      const codeEl = pre.querySelector('code');
      const text = codeEl?.textContent || pre.textContent || '';
      setHoveredCodePre({
        top: rect.top + 8,
        right: window.innerWidth - rect.right + 8,
        code: text,
      });
    } else {
      if (hoveredCodePre && !target.closest('.code-floating-copy-btn')) {
        setHoveredCodePre(null);
      }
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
        (editor.chain().focus() as any).updateCalloutAttrs({
          type: next.nextType,
          icon: next.nextIcon,
        }).run();
      }
    }
  };
  const handleImageUpload = async (file: File | Blob, customName?: string) => {
    if (!editor || isEditorReadOnly) return;
    const currentWs = kbStore.getActiveWorkspace();
    const wsId = currentWs?.id || 'ws-default';
    setIsUploadingImage(true);
    setUploadError(null);
    try {
      const res = await apiClient.uploadImagePipeline(file, wsId, docId, customName);
      editor.chain().focus().insertContent({ type: 'image', attrs: {
        src: res.fileUrl, alt: res.filename, attachmentId: res.attachmentId,
      } }).run();
    } catch (err: any) {
      console.error('图片上传失败:', err);
      setUploadError(err?.message || '图片上传失败，请重试');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const file = files[0];
      void handleImageUpload(file);
      e.target.value = '';
    }
  };

  const emojiOptions = ['📄', '📝', '💡', '🚀', '📌', '✨', '📚', '🎯', '⚙️', '🔍', '📋', '🎨', '💼', '📊', '⚡️', '🌟'];

  const coverOptions = [
    { name: '晨曦暖阳', gradient: 'linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%)' },
    { name: '蔚蓝天际', gradient: 'linear-gradient(135deg, #a1c4fd 0%, #c2e9fb 100%)' },
    { name: '柔和薄荷', gradient: 'linear-gradient(135deg, #d4fc79 0%, #96e6a1 100%)' },
    { name: '暮光紫霞', gradient: 'linear-gradient(135deg, #e0c3fc 0%, #8ec5fc 100%)' },
    { name: '极简银灰', gradient: 'linear-gradient(135deg, #eef2f3 0%, #8e9eab 100%)' },
  ];

  const handleCreateInlineComment = async () => {
    if (!commentCreatorText.trim() || !selectedCommentRange || !editor) return;
    const anchorMarkId = `comment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const { from, to } = selectedCommentRange;

    editor
      .chain()
      .focus()
      .setTextSelection({ from, to })
      .setComment({ commentId: anchorMarkId, isResolved: false })
      .run();

    try {
      const created = await kbStore.addComment(docId, commentCreatorText.trim(), anchorMarkId);
      setDocComments((prev) => {
        if (prev.some((c) => c.anchorMarkId === anchorMarkId || c.id === created.id)) return prev;
        return [...prev, created];
      });
    } catch {
      const fallback: CommentDto = {
        id: anchorMarkId,
        docId,
        parentId: null,
        anchorMarkId,
        content: commentCreatorText.trim(),
        isResolved: false,
        authorId: apiClient.getCurrentUser()?.id || 'local-user',
        authorName: apiClient.getCurrentUser()?.username || '本地用户',
        authorAvatar: null,
        replies: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setDocComments((prev) => [...prev, fallback]);
    }

    setShowCommentCreator(false);
    setCommentCreatorText('');
    setSelectedCommentRange(null);
  };

  const handleToggleResolveInline = async (commentId: string) => {
    try {
      await kbStore.toggleResolveComment(docId, commentId);
    } catch {
      // offline fallback
    }
    setDocComments((prev) =>
      prev.map((c) => {
        if (c.id === commentId || c.anchorMarkId === commentId) {
          return { ...c, isResolved: !c.isResolved };
        }
        return c;
      }),
    );
    const updated = docComments.find((c) => c.id === commentId || c.anchorMarkId === commentId);
    const isNowResolved = !updated?.isResolved;
    const markEls = document.querySelectorAll(`[data-comment-id="${commentId}"]`);
    markEls.forEach((el) => {
      if (isNowResolved) {
        el.classList.add('resolved');
      } else {
        el.classList.remove('resolved');
      }
    });
  };

  const handleAddInlineReply = async (parentCommentId: string) => {
    if (!activeReplyText.trim()) return;
    try {
      await kbStore.addReply(docId, parentCommentId, activeReplyText.trim());
    } catch {
      // offline reply fallback
    }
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
      prev.map((c) => {
        if (c.id === parentCommentId || c.anchorMarkId === parentCommentId) {
          return {
            ...c,
            replies: [...(c.replies || []), newReply],
          };
        }
        return c;
      }),
    );
    setActiveReplyText('');
  };

  const handleDeleteInlineComment = async (commentId: string, anchorMarkId?: string | null) => {
    try {
      await kbStore.deleteComment(docId, commentId);
    } catch {
      // offline delete
    }
    setDocComments((prev) => prev.filter((c) => c.id !== commentId && c.anchorMarkId !== commentId));
    setActiveCommentId(null);
    setActiveCommentPos(null);
    if (anchorMarkId) {
      const markEls = document.querySelectorAll(`[data-comment-id="${anchorMarkId}"]`);
      markEls.forEach((el) => {
        el.classList.remove('syncnote-comment-mark', 'resolved');
      });
    }
  };

  if (!editor) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-[#748079]">
        <div className="flex items-center gap-2.5">
          <div className="w-4 h-4 border-2 border-[#263c35] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-medium">载入协同创作空间...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="sn-editor-shell flex flex-col h-full bg-white relative select-text">
      {saveFailed && <div role="alert" className="bg-amber-100 px-4 py-2 text-sm text-amber-900">文档暂时无法保存到服务器，请保留此页面并检查服务状态。</div>}
      {/* 1. Notion-style Top Bar Header */}
      <header className="h-11 px-3 sm:px-6 border-b border-[rgba(55,53,47,0.08)] bg-white/90 backdrop-blur-md flex items-center justify-between sticky top-0 z-30 gap-2">
        {/* Left: Sidebar Toggle + Breadcrumb Info */}
        <div className={`flex items-center gap-1.5 min-w-0 text-xs text-[#748079] font-medium select-none transition-all duration-200 ${!isSidebarOpen ? 'ml-12' : ''}`}>
          {isSidebarOpen && onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="p-1 hover:bg-[rgba(55,53,47,0.08)] rounded text-[#748079] hover:text-[#263c35] transition-colors"
              title="折叠侧边栏 (Ctrl+\)"
            >
              <PanelLeftClose size={15} />
            </button>
          )}

          <nav aria-label="面包屑导航" className="flex items-center gap-1.5 truncate">
            <ol className="flex items-center gap-1.5 truncate list-none p-0 m-0">
              <li>
                <button
                  type="button"
                  onClick={onNavigateHome}
                  className="text-[#9aa59d] hover:text-[#263c35] hover:underline transition-colors flex items-center gap-1 flex-shrink-0"
                  title="返回空间主页"
                >
                  <span>{workspaceName}</span>
                </button>
              </li>

              {breadcrumbs.length > 0 ? (
                breadcrumbs.map((item, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <li key={item.id} className="flex items-center gap-1.5 truncate">
                      <span aria-hidden="true" className="text-[#9aa59d]/70">/</span>
                      {isLast ? (
                        <div aria-current="page" className="flex items-center gap-1 truncate text-[#263c35] font-medium">
                          <span className="text-sm flex-shrink-0">{docEmoji || item.icon || '📄'}</span>
                          <span className="truncate max-w-[140px] sm:max-w-[200px] md:max-w-[280px]">
                            {localTitle || item.title || '无标题文档'}
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectDoc?.(item.id)}
                          className="flex items-center gap-1 text-[#748079] hover:text-[#263c35] hover:underline transition-colors truncate max-w-[100px] sm:max-w-[150px]"
                          title={`跳转到 ${item.title}`}
                        >
                          {item.icon && <span className="text-xs flex-shrink-0">{item.icon}</span>}
                          <span className="truncate">{item.title}</span>
                        </button>
                      )}
                    </li>
                  );
                })
              ) : (
                <li className="flex items-center gap-1.5 truncate">
                  <span aria-hidden="true" className="text-[#9aa59d]">/</span>
                  <div aria-current="page" className="flex items-center gap-1 truncate text-[#263c35] font-medium">
                    <span className="text-sm">{docEmoji}</span>
                    <span className="truncate max-w-xs sm:max-w-md md:max-w-lg lg:max-w-xl">
                      {localTitle || '无标题文档'}
                    </span>
                  </div>
                </li>
              )}
            </ol>
          </nav>

          <div className="hidden xl:flex items-center gap-1.5 ml-2 text-[11px] flex-shrink-0 whitespace-nowrap">
            <span
              className={`inline-block w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                isConnected ? 'bg-emerald-500 ring-2 ring-emerald-500/20' : 'bg-[#9aa59d]'
              }`}
            />
            <span className="text-[#9aa59d] whitespace-nowrap">
              {saveFailed ? '保存失败，请保留页面'
                : isSynced && isConnected
                ? isSaving ? '正在保存到服务器…' : '已保存到服务器 ✓'
                : isConnected
                ? '正在云端同步...'
                : !provider && !token
                ? '本地编辑中 (离线保存)'
                : '未连接云端 (只读)'}
            </span>
          </div>
        </div>

        {/* Right: Actions (Lock, Avatars, Share, Star, History, Comments, Export) */}
        <div className="flex items-center gap-1 select-none text-xs flex-shrink-0">
          {/* Active Collaborators */}
          {activeUsers.length > 0 && (
            <div className="flex items-center gap-1 mr-1">
              <div className="flex -space-x-1.5 overflow-hidden">
                {activeUsers.slice(0, 4).map((user, idx) => (
                  <div
                    key={idx}
                    title={user.name}
                    className="inline-block h-5 w-5 rounded-full ring-2 ring-white flex items-center justify-center text-[9px] text-white font-bold shadow-xs"
                    style={{ backgroundColor: user.color || '#3b82f6' }}
                  >
                    {user.name.slice(0, 1).toUpperCase()}
                  </div>
                ))}
                {activeUsers.length > 4 && (
                  <div
                    title={`还有 ${activeUsers.length - 4} 位协作者`}
                    className="inline-block h-5 w-5 rounded-full ring-2 ring-white bg-[#64748b] flex items-center justify-center text-[9px] text-white font-semibold shadow-xs"
                  >
                    +{activeUsers.length - 4}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Exclusive Lease Lock Button */}
          <button
            type="button"
            onClick={handleToggleLock}
            disabled={isLockedByOther}
            className={`flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors whitespace-nowrap flex-shrink-0 ${
              isLockedByMe
                ? 'bg-amber-100 text-amber-900 font-medium hover:bg-amber-200'
                : isLockedByOther
                ? 'bg-rose-50 text-rose-600 opacity-90 cursor-not-allowed'
                : 'text-[#263c35] hover:bg-[rgba(55,53,47,0.08)]'
            }`}
            title={
              isLockedByMe
                ? `你已开启专心编辑模式 (剩余 ${lockRemaining}秒，点击可提前解除)`
                : isLockedByOther
                ? `${lockState.lockedByName || '其他成员'} 正在编辑中，暂不可修改`
                : '开启专心编辑模式 (防他人同时修改冲突)'
            }
          >
            {isLockedByMe ? (
              <>
                <Lock size={12} className="text-amber-800 flex-shrink-0" />
                <span className="whitespace-nowrap">专心编辑中 ({lockRemaining}s)</span>
              </>
            ) : isLockedByOther ? (
              <>
                <Lock size={12} className="text-rose-500 flex-shrink-0" />
                <span className="whitespace-nowrap">他人编辑中</span>
              </>
            ) : (
              <>
                <Unlock size={12} className="text-[#748079] flex-shrink-0" />
                <span className="hidden sm:inline whitespace-nowrap">专心编辑</span>
              </>
            )}
          </button>

          {/* Share Button (Notion Style Blue Pill) */}
          <button
            type="button"
            onClick={onOpenShare}
            className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-[#287d67] text-white hover:bg-[#1e6754] transition-colors shadow-2xs whitespace-nowrap flex-shrink-0"
            title="生成受控外链"
          >
            <Share2 size={12} className="flex-shrink-0" />
            <span className="whitespace-nowrap">分享</span>
          </button>

          {/* Favorite Star Button (Notion Header Feature) */}
          {onToggleFavorite && (
            <button
              type="button"
              onClick={onToggleFavorite}
              className="p-1.5 rounded hover:bg-[rgba(55,53,47,0.08)] transition-colors"
              title={isFavorite ? '取消收藏' : '添加收藏'}
            >
              <Star
                size={14}
                className={isFavorite ? 'text-amber-500 fill-amber-500' : 'text-[#748079]'}
              />
            </button>
          )}

          {/* Comments Button */}
          <button
            type="button"
            onClick={onOpenComments}
            className="p-1.5 rounded text-[#748079] hover:text-[#263c35] hover:bg-[rgba(55,53,47,0.08)] transition-colors relative"
            title="文档批注与讨论"
          >
            <MessageSquare size={14} />
            {commentCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 px-1 py-0.2 bg-amber-500 text-white rounded-full text-[9px] font-bold">
                {commentCount}
              </span>
            )}
          </button>

          {/* Versions History */}
          <button
            type="button"
            onClick={onOpenVersions}
            className="p-1.5 rounded text-[#748079] hover:text-[#263c35] hover:bg-[rgba(55,53,47,0.08)] transition-colors"
            title="历史里程碑版本"
          >
            <History size={14} />
          </button>

          {/* Document Outline Toggle */}
          <button
            type="button"
            onClick={() => setIsOutlineOpen((prev) => !prev)}
            className={`p-1.5 rounded transition-colors ${
              isOutlineOpen
                ? 'bg-[#e6f0e8] text-[#195a47]'
                : 'text-[#748079] hover:text-[#263c35] hover:bg-[rgba(55,53,47,0.08)]'
            }`}
            title={isOutlineOpen ? '收起文档大纲' : '展开文档大纲'}
            aria-label="文档大纲"
          >
            <ListTree size={14} />
          </button>

          {/* Export Menu */}
          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExportMenuOpen((prev) => !prev);
              }}
              className="p-1.5 rounded text-[#748079] hover:text-[#263c35] hover:bg-[rgba(55,53,47,0.08)] transition-colors"
              title="导出文档"
            >
              <Download size={14} />
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-44 bg-white border border-[#dfe7e0] rounded shadow-[0_8px_24px_rgba(15,15,15,0.12)] py-1.5 z-40 text-xs text-[#263c35]">
                <div className="px-3 py-1 text-[10px] font-semibold text-[#748079] uppercase tracking-wider">
                  导出副本
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onExport?.('markdown');
                    setExportMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#e5eee7] transition-colors duration-150 flex items-center justify-between"
                >
                  <span>Markdown 文档</span>
                  <span className="text-[10px] text-[#9aa59d]">.md</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExport?.('html');
                    setExportMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#e5eee7] transition-colors duration-150 flex items-center justify-between"
                >
                  <span>独立 HTML 网页</span>
                  <span className="text-[10px] text-[#9aa59d]">.html</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExport?.('pdf');
                    setExportMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#e5eee7] transition-colors duration-150 flex items-center justify-between"
                >
                  <span>PDF 打印副本</span>
                  <span className="text-[10px] text-[#9aa59d]">.pdf</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExport?.('docx');
                    setExportMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[rgba(55,53,47,0.08)] flex items-center justify-between"
                >
                  <span>Word 文档</span>
                  <span className="text-[10px] text-[#9aa59d]">.docx</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 2. Full Notion-style Fixed Formatting Bar (Zero features stripped) */}
      {!isEditorReadOnly && (
        <div
          role="toolbar"
          aria-label="文档编辑工具栏"
          className="border-b border-[rgba(55,53,47,0.08)] bg-white/95 backdrop-blur-xs sticky top-11 z-20 select-none"
        >
          <div className="max-w-[860px] mx-auto px-6 sm:px-10 md:px-12 py-1 flex items-center justify-between overflow-x-auto text-xs text-[#263c35]">
            <div className="flex items-center gap-1 flex-shrink-0">
              {/* Headings */}
              <div role="group" aria-label="标题层级" className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => editor.chain().focus().setParagraph().run()}
                  aria-pressed={editor.isActive('paragraph') && !editor.isActive('heading')}
                  className={`px-2 py-1 rounded text-xs transition-colors ${
                    editor.isActive('paragraph') && !editor.isActive('heading')
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="普通正文"
                >
                  正文
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
                  aria-pressed={editor.isActive('heading', { level: 1 })}
                  aria-label="大标题"
                  className={`p-1 rounded transition-colors ${
                    editor.isActive('heading', { level: 1 })
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="大标题 (Ctrl+Alt+1)"
                >
                  <Heading1 size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                  aria-pressed={editor.isActive('heading', { level: 2 })}
                  aria-label="中标题"
                  className={`p-1 rounded transition-colors ${
                    editor.isActive('heading', { level: 2 })
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="中标题 (Ctrl+Alt+2)"
                >
                  <Heading2 size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
                  aria-pressed={editor.isActive('heading', { level: 3 })}
                  aria-label="小标题"
                  className={`p-1 rounded transition-colors ${
                    editor.isActive('heading', { level: 3 })
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="小标题 (Ctrl+Alt+3)"
                >
                  <Heading3 size={15} aria-hidden="true" />
                </button>
              </div>

              <span role="separator" aria-orientation="vertical" className="w-px h-4 bg-[rgba(55,53,47,0.1)] mx-1" />

              {/* Text Styling Marks */}
              <div role="group" aria-label="文本样式" className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleBold().run()}
                  aria-pressed={editor.isActive('bold')}
                  aria-label="加粗 (Ctrl+B)"
                  className={`p-1 rounded transition-colors ${
                    editor.isActive('bold')
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="加粗 (Ctrl+B)"
                >
                  <Bold size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleItalic().run()}
                  aria-pressed={editor.isActive('italic')}
                  aria-label="斜体 (Ctrl+I)"
                  className={`p-1 rounded transition-colors ${
                    editor.isActive('italic')
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="斜体 (Ctrl+I)"
                >
                  <Italic size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleStrike().run()}
                  aria-pressed={editor.isActive('strike')}
                  aria-label="删除线"
                  className={`p-1 rounded transition-colors ${
                    editor.isActive('strike')
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="删除线"
                >
                  <Strikethrough size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleCode().run()}
                  aria-pressed={editor.isActive('code')}
                  aria-label="行内代码 (Ctrl+E)"
                  className={`p-1 rounded transition-colors ${
                    editor.isActive('code')
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="行内代码 (Ctrl+E)"
                >
                  <Code size={15} aria-hidden="true" />
                </button>
              </div>

              <span role="separator" aria-orientation="vertical" className="w-px h-4 bg-[rgba(55,53,47,0.1)] mx-1" />

              {/* Lists & Structural Blocks */}
              <div role="group" aria-label="排版与结构" className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleBulletList().run()}
                  aria-pressed={editor.isActive('bulletList')}
                  aria-label="无序列表"
                  className={`p-1 rounded transition-colors ${
                    editor.isActive('bulletList')
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="无序列表"
                >
                  <List size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleOrderedList().run()}
                  aria-pressed={editor.isActive('orderedList')}
                  aria-label="有序列表"
                  className={`p-1 rounded transition-colors ${
                    editor.isActive('orderedList')
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="有序列表"
                >
                  <ListOrdered size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleBlockquote().run()}
                  aria-pressed={editor.isActive('blockquote')}
                  aria-label="引用块"
                  className={`p-1 rounded transition-colors ${
                    editor.isActive('blockquote')
                      ? 'bg-[rgba(55,53,47,0.12)] font-semibold text-[#263c35]'
                      : 'hover:bg-[rgba(55,53,47,0.08)] text-[#748079]'
                  }`}
                  title="引用块"
                >
                  <Quote size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().setHorizontalRule().run()}
                  aria-label="插入分割线"
                  className="p-1 rounded hover:bg-[rgba(55,53,47,0.08)] text-[#748079] transition-colors"
                  title="插入分割线"
                >
                  <Minus size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={isUploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="插入图片 (支持拖拽/粘贴/秒传)"
                  className="p-1 rounded hover:bg-[rgba(55,53,47,0.08)] text-[#748079] transition-colors"
                  title="插入图片 (支持拖拽/粘贴/秒传)"
                >
                  {isUploadingImage ? (
                    <div className="w-3.5 h-3.5 border-2 border-[#263c35] border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <ImageIcon size={15} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="text-[11px] text-[#9aa59d] hidden lg:block flex-shrink-0 pl-3">
              输入 <kbd className="px-1 py-0.2 bg-[rgba(55,53,47,0.08)] rounded font-mono">/</kbd> 唤出快捷指令
            </div>
          </div>
        </div>
      )}

      {/* Locked Warning Notice */}
      {isLockedByOther && (
        <div className="bg-amber-50/90 border-b border-amber-200/80 px-8 py-2 text-xs text-amber-900 flex items-center gap-2">
          <AlertCircle size={14} className="text-amber-700 flex-shrink-0" />
          <span>
            当前文档正由 <strong>{lockState.lockedByName || '其他成员'}</strong> 专心编辑中。为防止内容互相覆盖，已自动开启<strong>保护模式（仅供查看）</strong>。
          </span>
        </div>
      )}

      {/* 3. Notion Document Canvas with Optional Cover Banner */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        <div ref={canvasScrollRef} className="flex-1 overflow-y-auto w-full relative">
        {/* Cover Banner (Notion Style) — pre-reserved placeholder eliminates CLS */}
        <div
          style={{ background: coverGradient || 'transparent' }}
          className={`w-full relative group transition-all duration-300 ease-out ${
            coverGradient ? 'h-36 opacity-100' : 'h-0 opacity-0'
          }`}
        >
            {!isEditorReadOnly && (
              <div className="absolute right-4 bottom-3 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1.5 bg-black/40 backdrop-blur-sm px-2 py-1 rounded-md text-white text-xs">
                <button
                  type="button"
                  onClick={() => setShowCoverPicker(true)}
                  className="hover:underline flex items-center gap-1"
                >
                  <ImageIcon size={12} />
                  <span>更换封面</span>
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => handleCoverSelect(null)}
                  className="hover:underline flex items-center gap-1 text-red-200"
                >
                  <X size={12} />
                  <span>移除</span>
                </button>
              </div>
            )}
          </div>

        {/* Uploading & Error Banners */}
        {isUploadingImage && (
          <div className="bg-blue-50/90 border-b border-blue-200/80 px-8 py-2 text-xs text-blue-900 flex items-center gap-2">
            <div className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
            <span>正在通过 MinIO S3 预签名直传上传图片（计算 SHA-256 秒传去重）...</span>
          </div>
        )}
        {uploadError && (
          <div className="bg-rose-50/90 border-b border-rose-200/80 px-8 py-2 text-xs text-rose-800 flex items-center justify-between">
            <span>图片上传异常：{uploadError}</span>
            <button type="button" onClick={() => setUploadError(null)} className="text-rose-600 hover:text-rose-900 font-bold px-1">×</button>
          </div>
        )}

        <div
          className="sn-editor-canvas px-6 sm:px-10 md:px-12 py-8 max-w-[860px] mx-auto w-full"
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
            if (isEditorReadOnly) return;
            if (e.dataTransfer?.types?.includes('Files')) {
              e.preventDefault();
            }
          }}
          onDrop={(e) => {
            if (isEditorReadOnly) return;
            const files = e.dataTransfer?.files;
            if (files && files.length > 0) {
              const file = files[0];
              if (file.type.startsWith('image/')) {
                e.preventDefault();
                void handleImageUpload(file);
              }
            }
          }}
        >
          {/* Header Hover Actions: Add Icon & Add Cover (Notion Signature) */}
          <div className="group mb-4">
            <div className="flex items-center gap-2 text-xs text-[#9aa59d] opacity-70 hover:opacity-100 focus-within:opacity-100 transition-opacity mb-2">
              <button
                type="button"
                disabled={isEditorReadOnly}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowEmojiPicker(true);
                }}
                className="hover:bg-[#e5eee7] px-2 py-1 rounded text-[#748079] hover:text-[#263c35] flex items-center gap-1 transition-colors duration-150"
              >
                <span>{docEmoji}</span>
                <span>更换图标</span>
              </button>
              {!coverGradient && !isEditorReadOnly && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowCoverPicker(true);
                  }}
                  className="hover:bg-[#e5eee7] px-2 py-1 rounded text-[#748079] hover:text-[#263c35] flex items-center gap-1 transition-colors duration-150"
                >
                  <ImageIcon size={13} />
                  <span>添加封面</span>
                </button>
              )}
            </div>

            {/* Document Emoji Icon */}
            <div className="relative inline-block mb-3">
              <button
                type="button"
                disabled={isEditorReadOnly}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowEmojiPicker((prev) => !prev);
                }}
                className={`text-5xl transition-colors duration-150 p-1 -ml-1 rounded hover:bg-[#e5eee7] ${
                  coverGradient ? '-mt-12 ring-2 ring-white rounded bg-white shadow-none' : ''
                }`}
                title="更换文档图标"
              >
                {docEmoji}
              </button>
              {showEmojiPicker && !isEditorReadOnly && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute left-0 top-full mt-2 bg-white border border-[#dfe7e0] rounded shadow-[0_8px_24px_rgba(15,15,15,0.12)] p-2.5 z-50 grid grid-cols-4 gap-1 w-56"
                >
                  {emojiOptions.map((e) => (
                    <button
                      key={e}
                      type="button"
                      onClick={() => handleEmojiSelect(e)}
                      className="text-2xl p-2 hover:bg-[#e5eee7] rounded transition-colors duration-150 flex items-center justify-center"
                    >
                      {e}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Cover Picker Dialog */}
            {showCoverPicker && !isEditorReadOnly && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white border border-[#dfe7e0] rounded shadow-[0_8px_24px_rgba(15,15,15,0.12)] p-3 z-50 mb-4 w-80"
              >
                <div className="text-xs font-semibold text-[#748079] uppercase tracking-wider mb-2">
                  选择封面
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {coverOptions.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => handleCoverSelect(c.gradient)}
                      style={{ background: c.gradient }}
                      className="h-12 rounded border border-black/10 hover:border-[#287d67] transition-colors duration-150 flex items-end p-1.5"
                    >
                      <span className="text-[10px] font-medium bg-black/40 text-white px-1.5 py-0.5 rounded backdrop-blur-xs">
                        {c.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Page Title Textarea (Auto-resizing, wraps gracefully without horizontal clipping) */}
            <textarea
              ref={titleTextareaRef}
              rows={1}
              value={localTitle}
              disabled={isEditorReadOnly}
              onChange={(e) => {
                handleTitleChange(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${e.target.scrollHeight}px`;
              }}
              onFocus={() => { titleFocused.current = true; }}
              onBlur={async () => {
                titleFocused.current = false;
                const nextTitle = localTitle.trim();
                if (!nextTitle || nextTitle === title) { setLocalTitle(title); return; }
                const saved = await onTitleChange?.(nextTitle);
                if (saved === false && !titleFocused.current) setLocalTitle(title);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  editor?.commands.focus();
                }
              }}
              placeholder="无标题文档"
              className="text-3xl sm:text-4xl font-bold text-[#263c35] border-none outline-none focus:ring-0 placeholder:text-[rgba(55,53,47,0.25)] w-full tracking-tight bg-transparent p-0 block leading-tight mb-2 resize-none overflow-hidden [field-sizing:content]"
            />

            <div className="flex items-center gap-2 text-xs text-[#9aa59d] select-none font-normal flex-wrap">
              <span className="flex items-center gap-1.5 text-emerald-600 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block animate-pulse" />
                全自动云端同步
              </span>
              <span>·</span>
              <span>全文 {charCount} 字</span>
              <span>·</span>
              <span>预计阅读 {Math.max(1, Math.ceil(charCount / 350))} 分钟</span>
            </div>
          </div>

          {/* ProseMirror Content Canvas */}
          <div
            className="min-h-[380px] pb-12"
            onMouseMove={handleEditorMouseMove}
            onClick={handleEditorClick}
          >
            <EditorContent editor={editor} />
          </div>

          {/* Sub-page Container Gallery Grid */}
          <SubpageGallery
            docId={docId}
            onSelectDoc={onSelectDoc}
            readOnly={isEditorReadOnly}
          />
        </div>
      </div>

      {/* Document Outline Right Panel / Drawer */}
      <DocumentOutline
        editor={editor}
        isOpen={isOutlineOpen}
        onClose={() => setIsOutlineOpen(false)}
        scrollContainerRef={canvasScrollRef}
      />
    </div>

      {/* 4. Floating Slash Command Palette (Notion Signature '/' feature with live query & keyboard navigation) */}
      {showSlashMenu && slashMenuPos && !isEditorReadOnly && (
        <div
          role="menu"
          aria-label="快捷插入菜单"
          style={{
            position: 'fixed',
            top: `${slashMenuPos.top}px`,
            left: `${slashMenuPos.left}px`,
            zIndex: 60,
          }}
          className="w-64 bg-white/95 backdrop-blur-md border border-[#e2e8e1] rounded-xl shadow-[0_12px_36px_-6px_rgba(28,63,45,0.18)] py-1.5 overflow-hidden text-xs text-[#203d32] animate-in fade-in zoom-in-95 duration-100 max-h-[360px] overflow-y-auto select-none"
        >
          {slashQuery ? (
            <div className="px-3 py-1.5 text-[11px] text-[#78867d] bg-[#f7f9f5] border-b border-[#edf2eb] flex items-center justify-between font-medium">
              <span>检索指令: <strong className="text-[#203d32] font-mono">/{slashQuery}</strong></span>
              <span className="font-mono text-[10px] text-[#9aa59d]">{filteredSlashCommands.length} 项</span>
            </div>
          ) : (
            <div className="px-3 py-1 text-[11px] font-semibold text-[#78867d] uppercase tracking-wider">
              快捷块指令
            </div>
          )}

          {filteredSlashCommands.length === 0 ? (
            <div className="px-3 py-5 text-center text-xs text-[#9aa59d]">
              未找到匹配块指令
            </div>
          ) : (
            filteredSlashCommands.map((cmd: SlashCommandItem, idx: number) => {
              const isSelected = selectedSlashIndex === idx;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onClick={() => executeSlashCommand(cmd.action)}
                  onMouseEnter={() => setSelectedSlashIndex(idx)}
                  className={`w-full px-3 py-1.5 text-left flex items-center gap-2.5 transition-colors group ${
                    isSelected
                      ? 'bg-[#e6f0e8] text-[#195a47] font-medium'
                      : 'hover:bg-[#f0f5f2] text-[#203d32]'
                  }`}
                >
                  <div className={`w-6 h-6 rounded-md flex items-center justify-center flex-shrink-0 transition-colors ${
                    isSelected ? 'bg-[#dbece1] text-[#195a47]' : 'bg-[#f0f7f4] text-[#287d67]'
                  }`}>
                    {cmd.icon}
                  </div>
                  <span className="flex-1 truncate">{cmd.label}</span>
                </button>
              );
            })
          )}
        </div>
      )}

      {/* 5. Floating Selection Toolbar (BubbleMenu alternative) */}
      {isTextSelected && bubblePos && !isEditorReadOnly && (
        <div
          role="toolbar"
          aria-label="划词快速格式工具栏"
          style={{
            position: 'fixed',
            top: `${bubblePos.top}px`,
            left: `${bubblePos.left}px`,
            transform: 'translateX(-50%)',
            zIndex: 50,
          }}
          className="flex items-center gap-0.5 bg-neutral-900/95 backdrop-blur-md text-white px-2.5 py-1.5 rounded-xl shadow-[0_16px_36px_-6px_rgba(0,0,0,0.35)] ring-1 ring-white/15 animate-in fade-in zoom-in-95 duration-100 select-none text-xs"
        >
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            aria-pressed={editor.isActive('bold')}
            aria-label="加粗 (Ctrl+B)"
            className={`p-1 rounded-md hover:bg-white/15 transition-colors ${
              editor.isActive('bold') ? 'text-emerald-400 bg-white/20 font-medium' : 'text-gray-200'
            }`}
            title="加粗 (Ctrl+B)"
          >
            <Bold size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            aria-pressed={editor.isActive('italic')}
            aria-label="斜体 (Ctrl+I)"
            className={`p-1 rounded-md hover:bg-white/15 transition-colors ${
              editor.isActive('italic') ? 'text-emerald-400 bg-white/20 font-medium' : 'text-gray-200'
            }`}
            title="斜体 (Ctrl+I)"
          >
            <Italic size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={`p-1 rounded-md hover:bg-white/15 transition-colors ${
              editor.isActive('strike') ? 'text-emerald-400 bg-white/20 font-medium' : 'text-gray-200'
            }`}
            title="删除线"
          >
            <Strikethrough size={13} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={`p-1 rounded-md hover:bg-white/15 transition-colors ${
              editor.isActive('code') ? 'text-emerald-400 bg-white/20 font-medium' : 'text-gray-200'
            }`}
            title="行内代码"
          >
            <Code size={13} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
            className={`p-1 rounded-md hover:bg-white/15 transition-colors ${
              editor.isActive('codeBlock') ? 'text-emerald-400 bg-white/20 font-medium' : 'text-gray-200'
            }`}
            title="代码块"
          >
            <span className="text-[11px] font-mono font-bold leading-none px-0.5">{'</>'}</span>
          </button>
          <button
            type="button"
            onClick={() => (editor.chain().focus() as any).toggleCallout().run()}
            className={`p-1 rounded-md hover:bg-white/15 transition-colors ${
              editor.isActive('callout') ? 'text-emerald-400 bg-white/20 font-medium' : 'text-gray-200'
            }`}
            title="提示框"
          >
            <AlertCircle size={13} />
          </button>
          <div className="w-px h-3.5 bg-gray-600 mx-1" />
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!editor) return;
              const { from, to } = editor.state.selection;
              if (from === to) return;
              const selectedText = editor.state.doc.textBetween(from, to, ' ');
              const domSelection = window.getSelection();
              let targetTop = 150;
              let targetLeft = 300;
              if (domSelection && domSelection.rangeCount > 0) {
                const range = domSelection.getRangeAt(0);
                const rect = range.getBoundingClientRect();
                targetTop = Math.max(60, rect.bottom + 8);
                targetLeft = Math.max(20, Math.min(window.innerWidth - 340, rect.left));
              } else if (bubblePos) {
                targetTop = bubblePos.top + 40;
                targetLeft = Math.max(20, Math.min(window.innerWidth - 340, bubblePos.left - 140));
              }
              setCommentCreatorPos({
                top: targetTop,
                left: targetLeft,
              });
              setSelectedCommentRange({ from, to, text: selectedText });
              setCommentCreatorText('');
              setShowCommentCreator(true);
              setIsTextSelected(false);
            }}
            className="syncnote-comment-btn flex items-center gap-1 px-2 py-0.5 rounded-md text-amber-300 hover:bg-white/15 transition-colors text-xs font-medium"
            title="添加划词批注"
          >
            <MessageSquare size={12} />
            <span>批注</span>
          </button>
        </div>
      )}

      {/* 6. Floating Code Block Copy Button */}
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
          title="复制代码"
        >
          {copiedCodeSuccess ? (
            <span className="text-emerald-400 font-sans font-medium flex items-center gap-1">已复制 ✓</span>
          ) : (
            <>
              <Code size={12} className="text-gray-400" />
              <span>复制代码</span>
            </>
          )}
        </button>
      )}
      {/* Hidden File Input for Image Upload */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
        className="hidden"
        onChange={handleFileInputChange}
      />

      {/* 7. Floating Inline Comment Creator Popover */}
      {showCommentCreator && commentCreatorPos && !isEditorReadOnly && (
        <div
          ref={commentCreatorRef}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            top: `${commentCreatorPos.top}px`,
            left: `${commentCreatorPos.left}px`,
            zIndex: 60,
          }}
          className="bg-white border border-[#dfe7e0] rounded-xl shadow-[0_12px_36px_rgba(15,15,15,0.16)] p-3 w-80 animate-in fade-in zoom-in-95 duration-150 select-none text-xs"
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5 font-semibold text-[#263c35]">
              <MessageSquare size={13} className="text-amber-500" />
              <span>添加划词批注</span>
            </div>
            <button
              type="button"
              onClick={() => setShowCommentCreator(false)}
              className="text-[#9aa59d] hover:text-[#263c35] p-0.5 rounded"
            >
              <X size={13} />
            </button>
          </div>

          {selectedCommentRange?.text && (
            <div className="text-[11px] text-[#748079] bg-[#f2f5f0] px-2.5 py-1.5 rounded-md truncate border-l-2 border-amber-500 mb-2 italic">
              “{selectedCommentRange.text}”
            </div>
          )}

          <textarea
            autoFocus
            rows={3}
            value={commentCreatorText}
            onChange={(e) => setCommentCreatorText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void handleCreateInlineComment();
              }
              if (e.key === 'Escape') {
                setShowCommentCreator(false);
              }
            }}
            placeholder="写下你的批注与意见 (Ctrl+Enter 发送)..."
            className="w-full text-xs text-[#263c35] bg-[#f2f5f0] focus:bg-white border border-[#dfe7e0] focus:border-[#287d67] rounded-md p-2 outline-none resize-none mb-2"
          />

          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[#9aa59d]">Ctrl+Enter 发送</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowCommentCreator(false)}
                className="px-2.5 py-1 rounded text-xs text-[#748079] hover:bg-[#e5eee7] transition-colors"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleCreateInlineComment()}
                disabled={!commentCreatorText.trim()}
                className="flex items-center gap-1 px-3 py-1 rounded text-xs font-medium bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-40 transition-colors shadow-2xs"
              >
                <Send size={11} />
                <span>发送批注</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 8. Active Floating Comment Thread Card */}
      {activeCommentId && activeCommentPos && (
        <div
          ref={commentThreadCardRef}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            top: `${activeCommentPos.top}px`,
            left: `${activeCommentPos.left}px`,
            zIndex: 60,
          }}
          className="bg-white border border-[#dfe7e0] rounded-xl shadow-[0_12px_36px_rgba(15,15,15,0.16)] p-3.5 w-84 max-w-[90vw] animate-in fade-in zoom-in-95 duration-150 text-xs"
        >
          {(() => {
            const comment = docComments.find(
              (c) => c.anchorMarkId === activeCommentId || c.id === activeCommentId,
            );
            if (!comment) {
              return (
                <div className="text-[#9aa59d] py-2 text-center">
                  <span>批注已移除或暂未同步</span>
                  <button
                    type="button"
                    onClick={() => setActiveCommentId(null)}
                    className="ml-2 text-blue-600 hover:underline"
                  >
                    关闭
                  </button>
                </div>
              );
            }

            return (
              <div className="flex flex-col gap-2.5">
                {/* Header: Author & Status & Actions */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-5 h-5 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center font-bold text-[10px]">
                      {comment.authorName ? comment.authorName.slice(0, 1).toUpperCase() : 'U'}
                    </div>
                    <div className="font-semibold text-[#263c35] text-xs">
                      {comment.authorName || '匿名作者'}
                    </div>
                    <span className="text-[10px] text-[#9aa59d]">
                      {comment.createdAt ? new Date(comment.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    {comment.isResolved && (
                      <span className="text-[10px] bg-emerald-50 text-emerald-600 px-1.5 py-0.5 rounded font-medium flex items-center gap-0.5">
                        <CheckCircle2 size={10} />
                        已解决
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveCommentId(null)}
                      className="text-[#9aa59d] hover:text-[#263c35] p-0.5 rounded"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>

                {/* Comment Content */}
                <div className="text-xs text-[#263c35] leading-relaxed whitespace-pre-wrap pl-7">
                  {comment.content}
                </div>

                {/* Replies Thread */}
                {comment.replies && comment.replies.length > 0 && (
                  <div className="pl-7 space-y-2 pt-1 border-t border-[#f0eee9]">
                    {comment.replies.map((reply) => (
                      <div key={reply.id} className="bg-[#f2f5f0] p-2 rounded-md">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-medium text-[#263c35] text-[11px]">
                            {reply.authorName || '协同成员'}
                          </span>
                          <span className="text-[9px] text-[#9aa59d]">
                            {reply.createdAt ? new Date(reply.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#55534e] whitespace-pre-wrap">
                          {reply.content}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Reply Box */}
                {!isEditorReadOnly && (
                  <div className="pl-7 pt-1 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={activeReplyText}
                      onChange={(e) => setActiveReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter' && activeReplyText.trim()) {
                          void handleAddInlineReply(comment.id);
                        }
                      }}
                      placeholder="回复批注..."
                      className="flex-1 text-xs bg-[#f2f5f0] border border-[#dfe7e0] focus:bg-white focus:border-[#287d67] rounded px-2 py-1 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddInlineReply(comment.id)}
                      disabled={!activeReplyText.trim()}
                      className="p-1.5 bg-[#263c35] text-white rounded hover:bg-black disabled:opacity-30 transition-colors"
                      title="发送回复"
                    >
                      <Send size={11} />
                    </button>
                  </div>
                )}

                {/* Bottom Card Actions: Resolve & Delete */}
                {!isEditorReadOnly && (
                  <div className="flex items-center justify-between pt-1 border-t border-[#f0eee9] pl-7 text-[11px]">
                    <button
                      type="button"
                      onClick={() => void handleToggleResolveInline(comment.id)}
                      className={`flex items-center gap-1 hover:underline transition-colors ${
                        comment.isResolved ? 'text-[#748079]' : 'text-emerald-600 font-medium'
                      }`}
                    >
                      <CheckCircle2 size={12} />
                      <span>{comment.isResolved ? '重新打开' : '标记已解决'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDeleteInlineComment(comment.id, comment.anchorMarkId)}
                      className="text-rose-500 hover:text-rose-700 flex items-center gap-0.5 hover:underline"
                    >
                      <Trash2 size={11} />
                      <span>删除</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};
