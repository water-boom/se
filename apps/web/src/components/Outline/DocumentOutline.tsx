import React, { useState, useEffect, useMemo, useCallback, useRef, useId } from 'react';
import type { InspectorTab } from '../../stores/drawerStore';
import { Editor } from '@tiptap/react';
import {
  ListTree,
  Search,
  X,
  PanelRight,
  ChevronDown,
  ChevronRight,
  BookOpen,
  ChevronsUpDown,
  MessageSquare,
  Check,
  RotateCcw,
  Trash2,
  Download,
  Shield,
  Send,
  GitCommitHorizontal,
  GitCompare,
  Plus,
  FolderTree,
  ArrowUpLeft,
  Clock,
  ExternalLink,
} from 'lucide-react';
import {
  AuditLogDto,
  CommentDto,
  DocPermission,
  DocumentVersionDetail,
  canResolveComment,
  isAtLeastEdit,
} from '@syncnote/shared';
import { toast } from 'sonner';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { DocEmblemIcon } from '../Editor/emblems';
import {
  Button,
  Badge,
  Input,
  Switch,
  ScrollArea,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  ConfirmDialog,
} from '../ui';
import { cn, formatAvatarInitials } from '../../lib/utils';
import { formatApiErrorMessage } from '../../lib/errorMessage';

export interface OutlineHeading {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  pos: number;
}

const HEADING_SCROLL_OFFSET = 24;
const HEADING_ACTIVE_OFFSET = 96;
const SCROLL_EPSILON = 2;

const INSPECTOR_WIDTH_KEY = 'noter.inspectorWidth';
const MIN_INSPECTOR_WIDTH = 248;
const MAX_INSPECTOR_WIDTH = 480;
const clampInspectorWidth = (width: number) =>
  Math.max(MIN_INSPECTOR_WIDTH, Math.min(MAX_INSPECTOR_WIDTH, width));

export type { InspectorTab } from '../../stores/drawerStore';

/**
 * Pure helper function to extract H1, H2, H3 headings from a ProseMirror document.
 */
export function extractOutlineHeadings(doc: any): OutlineHeading[] {
  if (!doc || typeof doc.descendants !== 'function') {
    return [];
  }
  const headings: OutlineHeading[] = [];
  doc.descendants((node: any, pos: number) => {
    if (node?.type?.name === 'heading') {
      const level = (node.attrs?.level || 1) as 1 | 2 | 3;
      const text = (node.textContent || '').trim();
      if (text) {
        headings.push({
          id: `heading-${pos}`,
          level,
          text,
          pos,
        });
      }
    }
  });
  return headings;
}

/**
 * Filter headings by search query (case-insensitive).
 */
export function filterOutlineHeadings(headings: OutlineHeading[], query: string): OutlineHeading[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return headings;
  return headings.filter((h) => h.text.toLowerCase().includes(trimmed));
}

/**
 * Compute reading progress percentage (0 - 100).
 */
export function calculateReadingProgress(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): number | null {
  const maxScroll = scrollHeight - clientHeight;
  if (maxScroll <= SCROLL_EPSILON) return null;
  const progress = (scrollTop / maxScroll) * 100;
  return Math.min(100, Math.max(0, Math.round(progress)));
}

export interface DocumentOutlineProps {
  editor: Editor | null;
  isOpen: boolean;
  docId?: string;
  docTitle?: string;
  isLocked?: boolean;
  canEdit?: boolean;
  canComment?: boolean;
  effectivePermission?: DocPermission;
  currentUserId?: string;
  canViewHistory?: boolean;
  activeTab?: InspectorTab;
  onTabChange?: (tab: InspectorTab) => void;
  watermarkEnabled?: boolean;
  onToggleWatermark?: (next: boolean) => void;
  onExportMarkdown?: () => void;
  pendingQuote?: string;
  onClearPendingQuote?: () => void;
  onCreateCommentWithMark?: (content: string) => Promise<void>;
  onCreateSubpage?: () => void;
  onSelectDoc?: (docId: string) => void;
  onNavigateHome?: () => void;
  onOpenVersionSheet?: (versionId?: string | null, showDiff?: boolean) => void;
  showPageOutline?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  className?: string;
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  DOC_CREATE: '创建文稿',
  DOC_TITLE_UPDATE: '更新标题',
  DOC_META_UPDATE: '更新图标/封面',
  DOC_MOVE: '调整目录层级',
  DOC_LOCK: '定稿锁定',
  DOC_UNLOCK: '解除定稿',
  DOC_FORCE_UNLOCK: '管理员强制解锁',
  VERSION_CREATE: '创建里程碑快照',
  VERSION_RESTORE: '恢复历史版本',
  ACL_CHANGE: '更新受限权限',
  SHARE_CREATE: '生成外链分享',
  SHARE_REVOKE: '撤销外链分享',
};

function formatDateTime(iso?: string | null): string {
  if (!iso) return '刚刚';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '刚刚';
    return d.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '刚刚';
  }
}

export const DocumentOutline: React.FC<DocumentOutlineProps> = ({
  editor,
  isOpen,
  docId = '',
  isLocked = false,
  canEdit = true,
  canComment,
  effectivePermission,
  currentUserId,
  canViewHistory = true,
  activeTab: controlledTab,
  onTabChange,
  watermarkEnabled = false,
  onToggleWatermark,
  onExportMarkdown,
  pendingQuote,
  onClearPendingQuote,
  onCreateCommentWithMark,
  onSelectDoc,
  onCreateSubpage,
  onNavigateHome,
  onOpenVersionSheet,
  showPageOutline = true,
  onOpen,
  onClose,
  scrollContainerRef,
  className = '',
}) => {
  const [internalTab, setInternalTab] = useState<InspectorTab>('outline');
  const rawActiveTab = controlledTab ?? internalTab;
  const activeTab: InspectorTab = !canViewHistory && rawActiveTab === 'history' ? 'outline' : rawActiveTab;
  const setTab = (next: InspectorTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const [headings, setHeadings] = useState<OutlineHeading[]>(() => {
    if (!editor?.state?.doc) return [];
    try {
      return extractOutlineHeadings(editor.state.doc);
    } catch {
      return [];
    }
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [readingProgress, setReadingProgress] = useState<number | null>(null);
  const [minimapHovered, setMinimapHovered] = useState(false);
  const [collapsedH2Ids, setCollapsedH2Ids] = useState<Set<string>>(new Set());
  const activeJump = useRef<{ id: string; top: number; arrived: boolean } | null>(null);
  const [inspectorWidth, setInspectorWidth] = useState(() => {
    try {
      const stored = Number(localStorage.getItem(INSPECTOR_WIDTH_KEY));
      return stored > 0 ? clampInspectorWidth(stored) : 288;
    } catch {
      return 288;
    }
  });
  const resizeStart = useRef<{ x: number; width: number } | null>(null);

  const resizeInspector = (width: number, persist = false) => {
    const nextWidth = clampInspectorWidth(width);
    setInspectorWidth(nextWidth);
    if (persist) {
      try { localStorage.setItem(INSPECTOR_WIDTH_KEY, String(nextWidth)); } catch {}
    }
  };

  // Comments, versions, lineage & audit state synchronized with kbStore
  const [comments, setComments] = useState<CommentDto[]>(() =>
    docId ? kbStore.getComments(docId) : [],
  );
  const [commentFilter, setCommentFilter] = useState<'open' | 'resolved'>('open');
  const [commentDraft, setCommentDraft] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const commentInputId = useId();
  const replyInputId = useId();

  const effectivePerm =
    effectivePermission ??
    (canEdit ? DocPermission.EDIT : canComment ? DocPermission.READ : DocPermission.NONE);
  const allowComment = canComment ?? canEdit;

  const [versions, setVersions] = useState<DocumentVersionDetail[]>(() =>
    docId ? kbStore.getVersions(docId) : [],
  );
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);
  const [snapshotNote, setSnapshotNote] = useState('');
  const [historyBusy, setHistoryBusy] = useState(false);
  const [confirmRestoreVer, setConfirmRestoreVer] = useState<DocumentVersionDetail | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);

  const [docNode, setDocNode] = useState<ExtendedDocNode | null>(() =>
    docId ? kbStore.findDoc(docId) : null,
  );
  const [parentDoc, setParentDoc] = useState<ExtendedDocNode | null>(() =>
    docId ? kbStore.getParentDoc(docId) : null,
  );
  const [subpages, setSubpages] = useState<ExtendedDocNode[]>(() => {
    const cur = docId ? kbStore.findDoc(docId) : null;
    return cur?.children ? [...cur.children] : [];
  });
  const [creatingSubpage, setCreatingSubpage] = useState(false);

  useEffect(() => {
    if (!docId) {
      setComments([]);
      setVersions([]);
      setDocNode(null);
      setParentDoc(null);
      setSubpages([]);
      setAuditLogs([]);
      return;
    }
    const sync = () => {
      setComments([...kbStore.getComments(docId)]);
      setVersions([...kbStore.getVersions(docId)]);
      const cur = kbStore.findDoc(docId);
      setDocNode(cur);
      setParentDoc(kbStore.getParentDoc(docId));
      setSubpages(cur?.children ? [...cur.children] : []);
    };
    sync();
    if (apiClient.getToken()) {
      void kbStore.loadComments(docId).catch(() => {});
      if (canViewHistory) {
        void kbStore.loadVersions(docId).catch(() => {});
        void apiClient
          .getDocumentAuditLogs(docId)
          .then((list) => setAuditLogs(list.slice(0, 12)))
          .catch(() => {});
      }
    }
    return kbStore.subscribe(sync);
  }, [docId, canViewHistory]);

  useEffect(() => {
    if (!docId || !isOpen || !apiClient.getToken() || !['comments', 'history'].includes(activeTab)) return;
    let busy = false;
    let disposed = false;
    const refresh = async () => {
      if (busy || disposed || document.visibilityState === 'hidden' || !navigator.onLine) return;
      busy = true;
      try {
        if (activeTab === 'comments') {
          await kbStore.loadComments(docId);
        } else if (canViewHistory) {
          const [, logs] = await Promise.all([
            kbStore.loadVersions(docId),
            apiClient.getDocumentAuditLogs(docId),
          ]);
          if (!disposed) setAuditLogs(logs.slice(0, 12));
        }
      } catch {
        // Keep the last loaded panel and try again on the next refresh.
      } finally {
        busy = false;
      }
    };
    void refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [docId, isOpen, activeTab, canViewHistory]);

  // 1. Scan headings on editor mount and updates
  useEffect(() => {
    if (!editor) return;

    const updateHeadings = () => {
      try {
        setHeadings(extractOutlineHeadings(editor.state.doc));
      } catch {
        // Ignore transient non-standard states
      }
    };

    updateHeadings();
    editor.on('update', updateHeadings);

    return () => { editor.off('update', updateHeadings); };
  }, [editor]);

  const getScrollContainer = useCallback(() =>
    scrollContainerRef?.current ?? editor?.view.dom.closest<HTMLElement>('.overflow-y-auto'),
  [editor, scrollContainerRef]);

  useEffect(() => {
    const container = getScrollContainer();
    if (!editor || !container) return;
    const headingNodes = headings.flatMap((heading) => {
      const element = editor.view.nodeDOM(heading.pos);
      return element instanceof HTMLElement ? [{ id: heading.id, element }] : [];
    });
    let frame: number | undefined;

    const updateReadingPosition = () => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        const { scrollTop, scrollHeight, clientHeight } = container;
        setReadingProgress(calculateReadingProgress(scrollTop, scrollHeight, clientHeight));

        const jump = activeJump.current;
        if (jump) {
          const atDestination = Math.abs(jump.top - scrollTop) <= SCROLL_EPSILON;
          if (atDestination) jump.arrived = true;
          if ((atDestination || !jump.arrived) && headingNodes.some((heading) => heading.id === jump.id)) {
            setActiveHeadingId(jump.id);
            return;
          }
          activeJump.current = null;
        }

        const activationY = container.getBoundingClientRect().top + HEADING_ACTIVE_OFFSET;
        let currentId: string | null = null;
        for (const { id, element } of headingNodes) {
          if (element.getBoundingClientRect().top > activationY) break;
          currentId = id;
        }
        const atBottom = scrollHeight - clientHeight > SCROLL_EPSILON &&
          scrollHeight - clientHeight - scrollTop <= SCROLL_EPSILON;
        if (atBottom && headingNodes.length) currentId = headingNodes[headingNodes.length - 1].id;
        setActiveHeadingId(currentId);
      });
    };
    const interruptJump = () => {
      activeJump.current = null;
      updateReadingPosition();
    };
    const finishScroll = () => {
      const jump = activeJump.current;
      if (jump && Math.abs(jump.top - container.scrollTop) > SCROLL_EPSILON) interruptJump();
    };

    container.addEventListener('scroll', updateReadingPosition, { passive: true });
    container.addEventListener('scrollend', finishScroll);
    container.addEventListener('wheel', interruptJump, { passive: true });
    container.addEventListener('pointerdown', interruptJump, { passive: true });
    container.addEventListener('keydown', interruptJump);
    const sizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateReadingPosition);
    sizeObserver?.observe(container);
    sizeObserver?.observe(editor.view.dom.closest('.sn-editor-canvas') ?? editor.view.dom);
    const cover = container.querySelector('.cover-stage');
    if (cover) sizeObserver?.observe(cover);
    updateReadingPosition();

    return () => {
      container.removeEventListener('scroll', updateReadingPosition);
      container.removeEventListener('scrollend', finishScroll);
      container.removeEventListener('wheel', interruptJump);
      container.removeEventListener('pointerdown', interruptJump);
      container.removeEventListener('keydown', interruptJump);
      sizeObserver?.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [editor, headings, getScrollContainer]);

  const handleHeadingClick = useCallback((heading: OutlineHeading) => {
    const container = getScrollContainer();
    const element = editor?.view.nodeDOM(heading.pos);
    if (!container || !(element instanceof HTMLElement)) return;
    const desiredTop = container.scrollTop + element.getBoundingClientRect().top -
      container.getBoundingClientRect().top - HEADING_SCROLL_OFFSET;
    const top = Math.max(0, Math.min(desiredTop, container.scrollHeight - container.clientHeight));
    activeJump.current = {
      id: heading.id,
      top,
      arrived: Math.abs(top - container.scrollTop) <= SCROLL_EPSILON,
    };
    setActiveHeadingId(heading.id);
    container.scrollTo({
      top,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [editor, getScrollContainer]);

  const toggleH2Collapse = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCollapsedH2Ids((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllH2 = useCallback(() => {
    setCollapsedH2Ids((prev) => {
      if (prev.size > 0) return new Set();
      return new Set(headings.filter((h) => h.level === 2).map((h) => h.id));
    });
  }, [headings]);

  const filteredHeadings = useMemo(
    () => filterOutlineHeadings(headings, searchQuery),
    [headings, searchQuery],
  );

  const charCount = editor?.state?.doc?.textContent?.length || 0;
  const estimatedReadTime = Math.max(1, Math.ceil(charCount / 350));

  const openCommentsCount = useMemo(
    () => comments.filter((c) => !c.isResolved).length,
    [comments],
  );
  const visibleComments = useMemo(
    () =>
      comments.filter((c) => (commentFilter === 'open' ? !c.isResolved : Boolean(c.isResolved))),
    [comments, commentFilter],
  );

  const handleSubmitComment = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const content = commentDraft.trim();
    if (!content || !docId || commentBusy || !canComment) return;
    setCommentBusy(true);
    try {
      if (pendingQuote && onCreateCommentWithMark && canEdit) {
        await onCreateCommentWithMark(content);
      } else {
        const payload = pendingQuote ? `> ${pendingQuote}\n\n${content}` : content;
        await kbStore.addComment(docId, payload);
      }
      setComments([...kbStore.getComments(docId)]);
      setCommentDraft('');
      onClearPendingQuote?.();
      if (commentFilter !== 'open') setCommentFilter('open');
    } catch (err) {
      toast.error(`发表批注失败：${formatApiErrorMessage(err, '请稍后重试')}`);
    } finally {
      setCommentBusy(false);
    }
  };

  const handleAddReply = async (e: React.FormEvent, parentId: string) => {
    e.preventDefault();
    const content = replyDraft.trim();
    if (!content || !docId || commentBusy) return;
    setCommentBusy(true);
    try {
      await kbStore.addReply(docId, parentId, content);
      setComments([...kbStore.getComments(docId)]);
      setReplyDraft('');
      setReplyingToId(null);
    } catch (err) {
      toast.error(`发送回复失败：${formatApiErrorMessage(err, '请稍后重试')}`);
    } finally {
      setCommentBusy(false);
    }
  };

  const handleToggleResolve = async (commentId: string) => {
    if (!docId || commentBusy) return;
    setCommentBusy(true);
    try {
      await kbStore.toggleResolveComment(docId, commentId);
      setComments([...kbStore.getComments(docId)]);
    } catch (err) {
      toast.error(`更新批注状态失败：${formatApiErrorMessage(err, '请稍后重试')}`);
    } finally {
      setCommentBusy(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!docId || commentBusy) return;
    setCommentBusy(true);
    try {
      await kbStore.deleteComment(docId, commentId);
      setComments([...kbStore.getComments(docId)]);
      toast.success('已删除批注');
    } catch (err) {
      toast.error(`删除批注失败：${formatApiErrorMessage(err, '请稍后重试')}`);
    } finally {
      setCommentBusy(false);
    }
  };

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docId || !snapshotNote.trim() || historyBusy) return;
    setHistoryBusy(true);
    try {
      await kbStore.createVersion(docId, snapshotNote.trim());
      setVersions([...kbStore.getVersions(docId)]);
      setSnapshotNote('');
      setCreatingSnapshot(false);
      toast.success('已记录历史版本里程碑');
    } catch (err) {
      toast.error(`创建快照失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally {
      setHistoryBusy(false);
    }
  };

  const handleQuickRestore = (ver: DocumentVersionDetail) => {
    if (!docId || historyBusy) return;
    setConfirmRestoreVer(ver);
  };

  const executeQuickRestore = async (ver: DocumentVersionDetail) => {
    if (!docId || historyBusy) return;
    setHistoryBusy(true);
    try {
      await kbStore.restoreVersion(docId, ver.id);
      setVersions([...kbStore.getVersions(docId)]);
      toast.success(`已前向恢复至 V${ver.versionNum}`);
    } catch (err) {
      toast.error(`恢复版本失败：${formatApiErrorMessage(err, '请稍后重试')}`);
    } finally {
      setHistoryBusy(false);
    }
  };

  const handleCreateSubpage = async () => {
    if (!docId || !canEdit || creatingSubpage) return;
    if (onCreateSubpage) { onCreateSubpage(); return; }
    setCreatingSubpage(true);
    try {
      const created = await kbStore.createDoc(docId, '新建子文稿');
      if (created?.id) {
        onSelectDoc?.(created.id);
      }
    } catch (err) {
      toast.error(`创建子文稿失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally {
      setCreatingSubpage(false);
    }
  };

  const progress = readingProgress !== null && (
    <div
      className={cn('sn-reading-progress', isOpen && 'sn-reading-progress-with-inspector')}
      style={{ '--sn-inspector-width': `${inspectorWidth}px` } as React.CSSProperties}
      role="progressbar"
      aria-label="阅读进度"
      aria-valuenow={readingProgress}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div style={{ transform: `scaleX(${readingProgress / 100})` }} />
    </div>
  );

  if (!isOpen) {
    return (
      <>
        {progress}
        {showPageOutline && (headings.length > 0 || onOpen) && (
          <nav
            className="sn-outline-minimap"
            aria-label={headings.length > 0 ? '本页目录' : '上下文检查器快捷入口'}
            data-testid="floating-outline-minimap"
            onMouseEnter={() => setMinimapHovered(true)}
            onMouseLeave={() => setMinimapHovered(false)}
            onFocus={() => setMinimapHovered(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setMinimapHovered(false);
              }
            }}
          >
            <div className="sn-minimap-strip">
              {onOpen && (
                <button
                  type="button"
                  className="sn-minimap-open"
                  onClick={onOpen}
                  title="展开完整检查器"
                  aria-label="展开完整检查器"
                >
                  <ListTree size={12} strokeWidth={1.75} />
                </button>
              )}
              {headings.length > 0 && (
              <div className="sn-minimap-ticks" aria-hidden="true">
                {headings.slice(0, 24).map((heading) => (
                  <button
                    key={heading.id}
                    type="button"
                    tabIndex={-1}
                    data-level={heading.level}
                    data-active={heading.id === activeHeadingId ? 'true' : undefined}
                    title={heading.text}
                    onClick={() => handleHeadingClick(heading)}
                  >
                    <span />
                  </button>
                ))}
              </div>
              )}
            </div>
            {headings.length > 0 && (
            <div className="sn-minimap-preview" data-open={minimapHovered ? 'true' : undefined}>
              <div className="sn-minimap-preview-head">
                <span>快速目录跳转</span>
                {readingProgress !== null && (
                  <span className="sn-minimap-progress">{readingProgress}%</span>
                )}
              </div>
              <ol>
                {headings.map((heading) => (
                  <li key={heading.id}>
                    <button
                      type="button"
                      data-level={heading.level}
                      aria-current={heading.id === activeHeadingId ? 'location' : undefined}
                      onClick={() => handleHeadingClick(heading)}
                    >
                      {heading.text}
                    </button>
                  </li>
                ))}
              </ol>
            </div>
            )}
          </nav>
        )}
      </>
    );
  }

  return (
    <>
      {progress}
      <aside
        role="navigation"
        aria-label="文档大纲导航"
        className={cn(
          'sn-document-outline z-20 flex h-full shrink-0 flex-col border-l border-line bg-sidebar select-none',
          className,
        )}
        style={{ '--sn-inspector-width': `${inspectorWidth}px` } as React.CSSProperties}
      >
      <div
        className="sn-inspector-resize"
        role="separator"
        aria-label="调整检查器宽度"
        aria-orientation="vertical"
        aria-valuemin={MIN_INSPECTOR_WIDTH}
        aria-valuemax={MAX_INSPECTOR_WIDTH}
        aria-valuenow={inspectorWidth}
        tabIndex={0}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          resizeStart.current = { x: event.clientX, width: inspectorWidth };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const start = resizeStart.current;
          if (start) resizeInspector(start.width + start.x - event.clientX);
        }}
        onPointerUp={(event) => {
          const start = resizeStart.current;
          resizeStart.current = null;
          if (start) resizeInspector(start.width + start.x - event.clientX, true);
        }}
        onPointerCancel={() => {
          if (resizeStart.current) resizeInspector(resizeStart.current.width);
          resizeStart.current = null;
        }}
        onLostPointerCapture={() => { resizeStart.current = null; }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          resizeInspector(inspectorWidth + (event.key === 'ArrowLeft' ? 16 : -16), true);
        }}
      />
      <Tabs
        value={activeTab}
        onValueChange={(v) => setTab(v as InspectorTab)}
        className="flex h-full min-h-0 flex-col"
      >
        {/* Inspector Header + Segmented Tabs */}
        <div className="shrink-0 space-y-2.5 border-b border-line p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-widest text-ink-subtle">
              页面检查器
            </span>
            {onClose && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={onClose}
                    aria-label="收起上下文检查器"
                  >
                    <PanelRight size={13} strokeWidth={1.5} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>收起右侧检查器</TooltipContent>
              </Tooltip>
            )}
          </div>

          <TabsList className={cn('grid w-full', canViewHistory ? 'grid-cols-4' : 'grid-cols-3')}>
            <TabsTrigger value="outline">大纲</TabsTrigger>
            <TabsTrigger value="comments">
              批注
              {openCommentsCount > 0 && (
                <span className="font-mono-tabular text-[10px] text-accent">
                  ({openCommentsCount})
                </span>
              )}
            </TabsTrigger>
            {canViewHistory && <TabsTrigger value="history">历史</TabsTrigger>}
            <TabsTrigger value="info">详情</TabsTrigger>
          </TabsList>
        </div>

        {/* TAB 1: DYNAMIC OUTLINE */}
        <TabsContent value="outline" className="flex min-h-0 flex-1 flex-col">
          <span className="sr-only">文档大纲</span>
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5 text-[11px] text-ink-muted">
            <span className="flex items-center gap-1">
              <BookOpen size={11} />
              预计阅读 {estimatedReadTime} 分钟
            </span>
            <span className="font-mono-tabular">{headings.length} 节</span>
          </div>

          <div className="flex items-center gap-1.5 border-b border-line px-3 py-2">
            <div className="relative flex flex-1 items-center">
              <Search size={12} className="pointer-events-none absolute left-2.5 text-ink-subtle" />
              <input
                type="text"
                aria-label="检索大纲章节"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="检索大纲章节..."
                className="h-7 w-full rounded-md border border-line bg-surface pl-7 pr-6 text-[11.5px] text-ink placeholder:text-ink-subtle focus:border-line-strong focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 text-ink-subtle hover:text-ink"
                  aria-label="清除大纲检索"
                >
                  <X size={11} />
                </button>
              )}
            </div>
            {headings.some((h) => h.level === 2) && (
              <Button
                variant="outline"
                size="icon"
                onClick={toggleAllH2}
                className="h-7 w-7 shrink-0"
                title={collapsedH2Ids.size > 0 ? '展开全部子章节' : '折叠全部子章节'}
                aria-label={collapsedH2Ids.size > 0 ? '展开全部子章节' : '折叠全部子章节'}
              >
                <ChevronsUpDown size={12.5} />
              </Button>
            )}
          </div>

          <ScrollArea className="flex-1 min-h-0">
            <div className="p-3">
              {filteredHeadings.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line px-3 py-8 text-center">
                  <ListTree size={16} className="mx-auto mb-2 text-ink-subtle" />
                  <p className="mb-1 text-xs font-medium text-ink-muted">
                    {searchQuery ? '未匹配到相关章节' : '暂无大纲内容'}
                  </p>
                  <p className="text-[11px] leading-relaxed text-ink-subtle">
                    {searchQuery
                      ? '尝试使用更短的关键词'
                      : '在正文中添加标题后，会在这里显示。'}
                  </p>
                </div>
              ) : (
                <div className="relative space-y-0.5 pl-2.5">
                  <div className="pointer-events-none absolute bottom-1.5 left-1 top-1.5 w-px bg-line" />
                  {filteredHeadings.map((heading, idx) => {
                    const isActive = activeHeadingId === heading.id;
                    const isH2 = heading.level === 2;
                    const isCollapsed = isH2 && collapsedH2Ids.has(heading.id);

                    if (!searchQuery && heading.level === 3) {
                      let precedingH2Id: string | null = null;
                      for (let i = idx - 1; i >= 0; i--) {
                        if (filteredHeadings[i].level === 2) {
                          precedingH2Id = filteredHeadings[i].id;
                          break;
                        }
                        if (filteredHeadings[i].level === 1) break;
                      }
                      if (precedingH2Id && collapsedH2Ids.has(precedingH2Id)) return null;
                    }

                    const levelIndentClass =
                      heading.level === 1 ? 'pl-2' : heading.level === 2 ? 'pl-3.5' : 'pl-6';

                    return (
                      <div
                        key={heading.id}
                        className={cn(
                          'group relative flex items-center gap-1 rounded-md pr-1.5 text-xs transition-colors',
                          levelIndentClass,
                          isActive
                            ? 'bg-accent-soft font-medium text-accent'
                            : 'text-ink-muted hover:bg-hover hover:text-ink',
                        )}
                      >
                        {isActive && (
                          <span className="absolute -left-1.5 top-1.5 bottom-1.5 w-[2px] rounded-full bg-accent" />
                        )}
                        <button
                          type="button"
                          aria-current={isActive ? 'location' : undefined}
                          onClick={() => handleHeadingClick(heading)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 rounded py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          <span
                            className={cn(
                              'font-mono-tabular inline-flex shrink-0 items-center justify-center rounded-[4px] px-1 text-[9px] font-semibold',
                              heading.level === 1
                                ? 'bg-ink text-canvas'
                                : heading.level === 2
                                  ? 'bg-accent-soft text-accent'
                                  : 'bg-hover text-ink-muted',
                            )}
                          >
                            H{heading.level}
                          </span>
                          <span className="min-w-0 flex-1 truncate tracking-tight" title={heading.text}>
                            {heading.text}
                          </span>
                        </button>
                        {isH2 && (
                          <button
                            type="button"
                            onClick={(e) => toggleH2Collapse(heading.id, e)}
                            className="shrink-0 rounded p-0.5 text-ink-subtle hover:text-ink"
                            title={isCollapsed ? '展开子章节' : '折叠子章节'}
                            aria-label={`${isCollapsed ? '展开' : '折叠'} ${heading.text}`}
                          >
                            {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </ScrollArea>
        </TabsContent>

        {/* TAB 2: MARGIN COMMENTS & CHRONOLOGICAL TIMESTAMPS */}
        <TabsContent value="comments" className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2">
            <div className="inline-flex rounded-md border border-line bg-subtle p-0.5">
              <button
                type="button"
                onClick={() => setCommentFilter('open')}
                className={cn(
                  'rounded-[4px] px-2.5 py-1 text-[11px] font-medium transition-colors',
                  commentFilter === 'open'
                    ? 'bg-surface text-ink shadow-ambient'
                    : 'text-ink-muted hover:text-ink',
                )}
              >
                待处理
              </button>
              <button
                type="button"
                onClick={() => setCommentFilter('resolved')}
                className={cn(
                  'rounded-[4px] px-2.5 py-1 text-[11px] font-medium transition-colors',
                  commentFilter === 'resolved'
                    ? 'bg-surface text-ink shadow-ambient'
                    : 'text-ink-muted hover:text-ink',
                )}
              >
                已解决
              </button>
            </div>
            {canViewHistory && canEdit && !isLocked ? (
              <button
                type="button"
                onClick={() => { setCreatingSnapshot(true); setTab('history'); }}
                className="rounded px-1.5 py-1 text-[11px] text-ink-muted hover:bg-hover hover:text-ink"
              >保存评审快照</button>
            ) : (
              <span className="font-mono-tabular text-[11px] text-ink-subtle">{visibleComments.length} 条</span>
            )}
          </div>

          {docNode && (
            <div className="flex items-center justify-between border-b border-line bg-subtle/40 px-3.5 py-1.5 text-[10.5px] text-ink-subtle">
              <span className="inline-flex items-center gap-1">
                <Clock size={10.5} />
                <span>更新于 {formatDateTime(docNode.updatedAt)}</span>
              </span>
              <span className="font-mono-tabular">创建 {formatDateTime(docNode.createdAt)}</span>
            </div>
          )}

          <ScrollArea className="flex-1 min-h-0">
            <div className="space-y-2.5 p-3">
              {visibleComments.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line px-3 py-10 text-center">
                  <MessageSquare size={18} className="mx-auto mb-2 text-ink-subtle" />
                  <p className="text-xs font-medium text-ink-muted">
                    {commentFilter === 'open' ? '暂无待处理批注' : '暂无已归档批注'}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-subtle">
                    划选正文并点击「批注」可边读边评
                  </p>
                </div>
              ) : (
                visibleComments.map((c) => {
                  const isAuthor = Boolean(currentUserId && c.authorId && c.authorId === currentUserId);
                  const allowResolve = canResolveComment(effectivePerm, isAuthor, false);
                  const allowDelete = isAtLeastEdit(effectivePerm) || isAuthor;

                  return (
                    <div
                      key={c.id}
                      className="rounded-lg border border-line bg-surface p-3 shadow-ambient select-text"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-mono-tabular inline-flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden whitespace-nowrap rounded-full border border-line bg-subtle text-[10.5px] font-semibold leading-none text-ink">
                            {formatAvatarInitials(c.authorName || c.guestName, '访')}
                          </span>
                          <span className="truncate text-xs font-medium text-ink">
                            {c.authorName || c.guestName || '协作者'}
                          </span>
                        </div>
                        <span className="font-mono-tabular shrink-0 text-[10px] text-ink-subtle">
                          {formatDateTime(c.createdAt)}
                        </span>
                      </div>

                      <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-ink-muted">
                        {c.content}
                      </p>

                      {c.replies && c.replies.length > 0 && (
                        <div className="mt-2.5 space-y-2 border-l-2 border-line pl-2.5">
                          {c.replies.map((reply) => (
                            <div key={reply.id} className="rounded bg-canvas/70 px-2 py-1.5 text-[11px]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-ink truncate">
                                  {reply.authorName || reply.guestName || '协作者'}
                                </span>
                                <span className="font-mono-tabular shrink-0 text-[10px] text-ink-subtle">
                                  {formatDateTime(reply.createdAt)}
                                </span>
                              </div>
                              <p className="mt-1 whitespace-pre-wrap leading-relaxed text-ink-muted">
                                {reply.content}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {(allowComment || allowResolve || allowDelete) && (
                        <div className="mt-2.5 flex items-center justify-end gap-1 border-t border-line pt-2">
                          {allowComment && (
                            <button
                              type="button"
                              aria-expanded={replyingToId === c.id}
                              disabled={commentBusy}
                              onClick={() => {
                                setReplyingToId((prev) => (prev === c.id ? null : c.id));
                                setReplyDraft('');
                              }}
                              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-ink-muted transition-colors hover:bg-hover hover:text-ink"
                            >
                              <MessageSquare size={11} />
                              <span>{replyingToId === c.id ? '收起' : '回复'}</span>
                            </button>
                          )}
                          {allowResolve && (
                            <button
                              type="button"
                              disabled={commentBusy}
                              onClick={() => void handleToggleResolve(c.id)}
                              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-hover"
                            >
                              {c.isResolved ? <RotateCcw size={11} /> : <Check size={11} />}
                              <span>{c.isResolved ? '重新打开' : '标记解决'}</span>
                            </button>
                          )}
                          {allowDelete && (
                            <button
                              type="button"
                              disabled={commentBusy}
                              onClick={() => void handleDeleteComment(c.id)}
                              className="inline-flex items-center rounded p-1 text-ink-subtle transition-colors hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                              title="删除批注"
                              aria-label="删除批注"
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>
                      )}

                      {allowComment && replyingToId === c.id && (
                        <form
                          onSubmit={(e) => void handleAddReply(e, c.id)}
                          className="mt-2 flex items-center gap-1.5 border-t border-line pt-2"
                        >
                          <label htmlFor={`${replyInputId}-${c.id}`} className="sr-only">
                            回复批注
                          </label>
                          <input
                            id={`${replyInputId}-${c.id}`}
                            type="text"
                            value={replyDraft}
                            onChange={(e) => setReplyDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                            }}
                            placeholder="回复批注..."
                            className="nt-input flex-1 px-2 py-1 text-xs"
                          />
                          <Button
                            type="submit"
                            variant="accent"
                            size="sm"
                            disabled={!replyDraft.trim() || commentBusy}
                          >
                            <Send size={11} />
                            <span>发送</span>
                          </Button>
                        </form>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </ScrollArea>

          {/* Bottom Side-by-side Comment Composer */}
          {allowComment && (
            <form onSubmit={handleSubmitComment} className="shrink-0 border-t border-line p-3 space-y-2">
              {pendingQuote && (
                <div className="flex items-start justify-between gap-2 border-l-2 border-accent pl-2.5 text-[11.5px] italic text-ink-muted font-serif-editorial">
                  <span className="line-clamp-2">“{pendingQuote}”</span>
                  {onClearPendingQuote && (
                    <button
                      type="button"
                      onClick={onClearPendingQuote}
                      className="text-ink-subtle hover:text-ink"
                      title="取消引用"
                      aria-label="取消引用"
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              )}
              <label htmlFor={commentInputId} className="sr-only">
                撰写边注或审阅意见
              </label>
              <textarea
                id={commentInputId}
                rows={3}
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    e.keyCode !== 229
                  ) {
                    e.preventDefault();
                    void handleSubmitComment();
                  }
                }}
                placeholder="撰写边注或审阅意见（Enter 发送）…"
                className="w-full resize-none rounded-md border border-line bg-surface p-2.5 text-xs leading-relaxed text-ink placeholder:text-ink-subtle focus:border-line-strong focus:outline-none focus:ring-2 focus:ring-accent-soft"
              />
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] text-ink-subtle">打开批注时自动更新</span>
                <Button
                  type="submit"
                  variant="accent"
                  size="sm"
                  disabled={!commentDraft.trim() || commentBusy}
                >
                  <Send size={11} />
                  <span>发布批注</span>
                </Button>
              </div>
            </form>
          )}
        </TabsContent>

        {/* TAB 3: GIT-STYLE VERTICAL VERSION TIMELINE + PULL-OUT DIFF */}
        {canViewHistory && (
          <TabsContent value="history" className="flex min-h-0 flex-1 flex-col">
            <div className="border-b border-line p-3 space-y-2">
              <div className="flex items-center justify-between gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCreatingSnapshot((prev) => !prev)}
                  disabled={!canEdit || isLocked}
                  className="flex-1 justify-center"
                >
                  <Plus size={12} />
                  <span>打点里程碑</span>
                </Button>
                {onOpenVersionSheet && (
                  <Button
                    variant="subtle"
                    size="sm"
                    onClick={() => onOpenVersionSheet(versions[0]?.id || null, false)}
                    title="拉出宽屏历史版本与 Myers Diff 对比面板"
                  >
                    <ExternalLink size={12} />
                    <span>拉出比对</span>
                  </Button>
                )}
              </div>

              {creatingSnapshot && (
                <form onSubmit={handleCreateSnapshot} className="space-y-1.5 pt-1">
                  <Input
                    aria-label="版本里程碑摘要"
                    value={snapshotNote}
                    onChange={(e) => setSnapshotNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
                        e.preventDefault();
                        return;
                      }
                      if (e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                        e.preventDefault();
                        setCreatingSnapshot(false);
                        setSnapshotNote('');
                      }
                    }}
                    placeholder="填写里程碑摘要（如 v1.2 定稿）…"
                    className="h-8 text-xs"
                    autoFocus
                  />
                  <div className="flex justify-end gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setCreatingSnapshot(false);
                        setSnapshotNote('');
                      }}
                    >
                      取消
                    </Button>
                    <Button
                      type="submit"
                      variant="accent"
                      size="sm"
                      disabled={!snapshotNote.trim() || historyBusy}
                    >
                      {historyBusy ? '正在保存…' : '保存节点'}
                    </Button>
                  </div>
                </form>
              )}
            </div>

            <ScrollArea className="flex-1 min-h-0">
              <div className="p-3.5">
                {/* Git Vertical Timeline Node Axis */}
                <div className="relative pl-6">
                  <div
                    aria-hidden="true"
                    className="absolute bottom-3 left-[7px] top-2 w-[1.5px] bg-line-strong"
                  />

                  {/* Current Working State (HEAD) */}
                  <div className="relative pb-4">
                    <span className="absolute -left-[21px] top-1 flex h-3 w-3 items-center justify-center rounded-full bg-accent ring-4 ring-accent-soft" />
                    <div className="rounded-lg border border-accent-border bg-accent/10 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent">
                          <GitCommitHorizontal size={12} />
                          <span>当前工作态 (HEAD)</span>
                        </span>
                        <span className="font-mono-tabular text-[10px] text-ink-subtle">
                          {charCount.toLocaleString()} 字
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-ink-muted">
                        {isLocked ? '文稿已定稿冻结，只读归档中' : '实时编辑与协同写入中'}
                      </p>
                    </div>
                  </div>

                  {/* Version Snapshot Commit Nodes */}
                  {versions.length === 0 ? (
                    <div className="relative pb-3">
                      <span className="absolute -left-[20px] top-1.5 h-2.5 w-2.5 rounded-full border border-line-strong bg-surface" />
                      <div className="rounded-lg border border-dashed border-line bg-surface/60 px-3 py-4 text-center text-[11px] text-ink-subtle">
                        暂无历史快照节点，点击上方「打点里程碑」创建首个版本节点
                      </div>
                    </div>
                  ) : (
                    versions.map((ver, idx) => (
                      <div key={ver.id} className="relative pb-4 last:pb-1">
                        <span
                          className={cn(
                            'absolute -left-[20px] top-2.5 h-2.5 w-2.5 rounded-full border-2 bg-canvas',
                            idx === 0 ? 'border-accent' : 'border-ink-subtle',
                          )}
                        />
                        <div className="rounded-lg border border-line bg-surface p-2.5 shadow-ambient transition-colors hover:border-line-strong">
                          <div className="flex items-center justify-between gap-2">
                            <Badge variant={idx === 0 ? 'accent' : 'neutral'} className="font-mono-tabular">
                              V{ver.versionNum}
                            </Badge>
                            <span className="font-mono-tabular text-[10px] text-ink-subtle">
                              {formatDateTime(ver.createdAt)}
                            </span>
                          </div>
                          <div className="mt-1.5 text-xs font-medium leading-snug text-ink">
                            {ver.changeNote || '里程碑版本快照'}
                          </div>
                          <div className="mt-1 text-[10.5px] text-ink-subtle">
                            提交者：{ver.authorName}
                          </div>
                          <div className="mt-2 flex items-center justify-end gap-1 border-t border-line pt-1.5">
                            {onOpenVersionSheet && (
                              <button
                                type="button"
                                onClick={() => onOpenVersionSheet(ver.id, ver.versionNum > 1)}
                                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-ink-muted transition-colors hover:bg-hover hover:text-ink"
                              >
                                <GitCompare size={11} />
                                <span>{ver.versionNum > 1 ? '拉出对比' : '查看全文'}</span>
                              </button>
                            )}
                            {canEdit && !isLocked && (
                              <button
                                type="button"
                                disabled={historyBusy}
                                onClick={() => void handleQuickRestore(ver)}
                                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-hover"
                              >
                                <RotateCcw size={11} />
                                <span>恢复</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}

                  {/* Chronological Document Audit Stream */}
                  {auditLogs.length > 0 && (
                    <div className="relative pt-2">
                      <div className="mb-2 text-[10.5px] font-medium uppercase tracking-wider text-ink-subtle">
                        近期编辑轨迹
                      </div>
                      {auditLogs.map((log) => (
                        <div key={log.id} className="relative pb-2.5 last:pb-0">
                          <span className="absolute -left-[19px] top-1.5 h-2 w-2 rounded-full bg-line-strong" />
                          <div className="flex items-baseline justify-between gap-2 text-[11px]">
                            <span className="truncate font-medium text-ink-muted">
                              {AUDIT_ACTION_LABELS[log.action] || log.action}
                            </span>
                            <span className="font-mono-tabular shrink-0 text-[10px] text-ink-subtle">
                              {formatDateTime(log.createdAt)}
                            </span>
                          </div>
                          {log.username && (
                            <div className="text-[10px] text-ink-subtle">操作者：{log.username}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </ScrollArea>
          </TabsContent>
        )}

        {/* TAB 4: DOCUMENT HIERARCHY LINEAGE, SUBPAGES & ARCHIVE INFO */}
        <TabsContent value="info" className="flex min-h-0 flex-1 flex-col">
          <ScrollArea className="flex-1 min-h-0">
            <div className="space-y-4 p-3.5">
              {/* Hierarchy & Subpages moved from Main Canvas */}
              <div className="space-y-2.5 border-b border-line pb-4">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-widest text-ink-subtle">
                    <FolderTree size={11} />
                    <span>文稿从属索引</span>
                  </span>
                  {canEdit && !isLocked && (
                    <button
                      type="button"
                      disabled={creatingSubpage}
                      onClick={() => void handleCreateSubpage()}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-hover"
                    >
                      <Plus size={11} />
                      <span>{creatingSubpage ? '创建中…' : '新建子页面'}</span>
                    </button>
                  )}
                </div>

                <div className="rounded-lg border border-line bg-surface p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-ink-subtle shrink-0">所属上级</span>
                    {parentDoc ? (
                      <button
                        type="button"
                        onClick={() => onSelectDoc?.(parentDoc.id)}
                        className="inline-flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium text-ink transition-colors hover:bg-hover hover:text-accent"
                        title={`跳转至 ${parentDoc.title}`}
                      >
                        <ArrowUpLeft size={11} className="shrink-0 text-ink-subtle" />
                        <span className="truncate">{parentDoc.title || '无标题文稿'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigateHome?.()}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
                      >
                        <span>工作空间根目录</span>
                      </button>
                    )}
                  </div>

                  <div className="border-t border-line pt-2">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] text-ink-subtle">
                      <span>下级子文稿</span>
                      <span className="font-mono-tabular">{subpages.length} 篇</span>
                    </div>
                    {subpages.length === 0 ? (
                      <div className="rounded border border-dashed border-line px-2.5 py-2.5 text-center text-[11px] text-ink-subtle">
                        当前页面暂无下级子文稿
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {subpages.map((child) => (
                          <button
                            key={child.id}
                            type="button"
                            onClick={() => onSelectDoc?.(child.id)}
                            className="group flex w-full items-center justify-between gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-xs transition-colors hover:border-line hover:bg-hover"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <DocEmblemIcon
                                icon={child.icon}
                                size={13}
                                className="shrink-0 text-ink-subtle group-hover:text-accent"
                              />
                              <span className="truncate font-medium text-ink">
                                {child.title || '新建子文稿'}
                              </span>
                            </span>
                            <ChevronRight
                              size={12}
                              className="shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="border-b border-line pb-4">
                <div className="mb-2.5 text-[10.5px] font-medium uppercase tracking-widest text-ink-subtle">
                  文档档案
                </div>
                <dl className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-subtle">文档 ID</dt>
                    <dd className="font-mono-tabular truncate max-w-[140px] text-ink" title={docId}>
                      {docId ? docId.slice(0, 14) : 'local-draft'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-subtle">实时字数</dt>
                    <dd className="font-mono-tabular text-ink">{charCount.toLocaleString()} 字</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-subtle">预计阅读</dt>
                    <dd className="font-mono-tabular text-ink">{estimatedReadTime} min</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-subtle">治理状态</dt>
                    <dd>
                      <Badge variant={isLocked ? 'accent' : 'ready'}>
                        <Shield size={10} />
                        {isLocked ? '已定稿锁定' : '协同可编辑'}
                      </Badge>
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="space-y-3 border-b border-line pb-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-ink">数字隐形水印</div>
                    <div className="mt-0.5 text-[11px] text-ink-subtle">
                      全视口低对比度对角溯源水印
                    </div>
                  </div>
                  <Switch
                    checked={watermarkEnabled}
                    onCheckedChange={(checked) => onToggleWatermark?.(checked)}
                    aria-label="开启或关闭数字水印"
                  />
                </div>

                {onExportMarkdown && (
                  <Button
                    variant="outline"
                    className="w-full justify-center"
                    onClick={onExportMarkdown}
                  >
                    <Download size={13} />
                    <span>导出 Markdown (.md)</span>
                  </Button>
                )}
              </div>
            </div>
          </ScrollArea>
        </TabsContent>
      </Tabs>
      </aside>

      <ConfirmDialog
        open={Boolean(confirmRestoreVer)}
        onOpenChange={(open) => { if (!open) setConfirmRestoreVer(null); }}
        title={confirmRestoreVer ? `恢复至 V${confirmRestoreVer.versionNum}？` : '确认恢复版本'}
        description={
          confirmRestoreVer
            ? `恢复 V${confirmRestoreVer.versionNum} 会生成新版本，保留原有历史。若当前已保存内容与最新快照不同，将为它创建备份。未保存的编辑不在备份中，请先确认协作者都已保存。`
            : ''
        }
        confirmText="前向恢复"
        destructive={false}
        onConfirm={() => {
          if (confirmRestoreVer) {
            return executeQuickRestore(confirmRestoreVer);
          }
        }}
      />
    </>
  );
};
