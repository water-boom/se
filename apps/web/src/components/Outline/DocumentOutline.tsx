import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Editor } from '@tiptap/react';
import {
  ListTree,
  Search,
  X,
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
import { AuditLogDto, CommentDto, DocumentVersionDetail } from '@syncnote/shared';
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
} from '../ui';
import { cn, formatAvatarInitials } from '../../lib/utils';

export interface OutlineHeading {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  pos: number;
}

export type InspectorTab = 'outline' | 'comments' | 'history' | 'info';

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
): number {
  const maxScroll = scrollHeight - clientHeight;
  if (maxScroll <= 0) return 100;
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
  canViewHistory?: boolean;
  activeTab?: InspectorTab;
  onTabChange?: (tab: InspectorTab) => void;
  watermarkEnabled?: boolean;
  onToggleWatermark?: (next: boolean) => void;
  onExportMarkdown?: () => void;
  pendingQuote?: string;
  onClearPendingQuote?: () => void;
  onCreateCommentWithMark?: (content: string) => Promise<void>;
  onSelectDoc?: (docId: string) => void;
  onNavigateHome?: () => void;
  onOpenVersionSheet?: (versionId?: string | null, showDiff?: boolean) => void;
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
  onNavigateHome,
  onOpenVersionSheet,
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
  const [readingProgress, setReadingProgress] = useState(0);
  const [collapsedH2Ids, setCollapsedH2Ids] = useState<Set<string>>(new Set());
  const [minimapHovered, setMinimapHovered] = useState(false);
  const rafIdRef = useRef<number | null>(null);

  // Comments, versions, lineage & audit state synchronized with kbStore
  const [comments, setComments] = useState<CommentDto[]>(() =>
    docId ? kbStore.getComments(docId) : [],
  );
  const [commentFilter, setCommentFilter] = useState<'open' | 'resolved'>('open');
  const [commentDraft, setCommentDraft] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);

  const [versions, setVersions] = useState<DocumentVersionDetail[]>(() =>
    docId ? kbStore.getVersions(docId) : [],
  );
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);
  const [snapshotNote, setSnapshotNote] = useState('');
  const [historyBusy, setHistoryBusy] = useState(false);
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
    editor.on('transaction', updateHeadings);

    return () => {
      editor.off('update', updateHeadings);
      editor.off('transaction', updateHeadings);
    };
  }, [editor]);

  // 2. Two-way ScrollSpy & reading progress tracking
  useEffect(() => {
    if (!editor) return;

    const findContainer = (): HTMLElement | null => {
      if (scrollContainerRef?.current) return scrollContainerRef.current;
      if (typeof editor.view?.dom?.closest === 'function') {
        const parentScroll = editor.view.dom.closest('.overflow-y-auto') as HTMLElement | null;
        if (parentScroll) return parentScroll;
      }
      return null;
    };

    const container = findContainer();
    if (!container) return;

    const handleScroll = () => {
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);

      rafIdRef.current = requestAnimationFrame(() => {
        const progress = calculateReadingProgress(
          container.scrollTop,
          container.scrollHeight,
          container.clientHeight,
        );
        setReadingProgress(progress);

        if (!editor.view?.dom) return;
        const headingElements = Array.from(
          editor.view.dom.querySelectorAll<HTMLElement>('h1, h2, h3'),
        );
        if (headingElements.length === 0) return;

        const containerRect = container.getBoundingClientRect();
        let currentActive: OutlineHeading | null = null;

        for (let i = 0; i < headingElements.length; i++) {
          const el = headingElements[i];
          const rect = el.getBoundingClientRect();
          if (rect.top - containerRect.top <= 140) {
            const headingText = (el.textContent || '').trim();
            const matched = headings.find((h) => h.text === headingText);
            if (matched) currentActive = matched;
          } else {
            break;
          }
        }

        if (currentActive) {
          setActiveHeadingId(currentActive.id);
        } else if (headings.length > 0 && container.scrollTop < 60) {
          setActiveHeadingId(headings[0].id);
        }
      });
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    return () => {
      container.removeEventListener('scroll', handleScroll);
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);
    };
  }, [editor, isOpen, headings, scrollContainerRef]);

  const handleHeadingClick = useCallback(
    (heading: OutlineHeading) => {
      if (!editor || !editor.view) return;
      let domNode: HTMLElement | null = null;

      try {
        const node = editor.view.nodeDOM(heading.pos);
        if (node instanceof HTMLElement) domNode = node;
        else if (node && (node as any).parentElement) domNode = (node as any).parentElement;
      } catch {
        // Fallback
      }

      if (!domNode && editor.view.dom) {
        const elements = editor.view.dom.querySelectorAll<HTMLElement>('h1, h2, h3');
        for (const el of Array.from(elements)) {
          if ((el.textContent || '').trim() === heading.text) {
            domNode = el;
            break;
          }
        }
      }

      if (domNode) {
        domNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
        domNode.classList.remove('heading-pulsing');
        void domNode.offsetWidth;
        domNode.classList.add('heading-pulsing');
        setTimeout(() => domNode?.classList.remove('heading-pulsing'), 1600);
      }

      setActiveHeadingId(heading.id);
    },
    [editor],
  );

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
    if (!content || !docId || commentBusy) return;
    setCommentBusy(true);
    try {
      if (pendingQuote && onCreateCommentWithMark) {
        await onCreateCommentWithMark(content);
      } else {
        await kbStore.addComment(docId, content);
      }
      setComments([...kbStore.getComments(docId)]);
      setCommentDraft('');
      onClearPendingQuote?.();
      if (commentFilter !== 'open') setCommentFilter('open');
    } catch {
      // keep user text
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

  const handleQuickRestore = async (ver: DocumentVersionDetail) => {
    if (!docId || historyBusy) return;
    if (!confirm(`恢复至 V${ver.versionNum} 将前向生成新版本并备份当前内容，是否继续？`)) {
      return;
    }
    setHistoryBusy(true);
    try {
      await kbStore.restoreVersion(docId, ver.id);
      setVersions([...kbStore.getVersions(docId)]);
      toast.success(`已前向恢复至 V${ver.versionNum}`);
    } catch (err) {
      toast.error(`恢复版本失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally {
      setHistoryBusy(false);
    }
  };

  const handleCreateSubpage = async () => {
    if (!docId || !canEdit || creatingSubpage) return;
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

  // Collapsed state: render floating reading Minimap HUD when document has headings
  if (!isOpen) {
    if (headings.length === 0) return null;

    return (
      <div
        role="navigation"
        aria-label="悬浮阅读目录导航"
        data-testid="floating-outline-minimap"
        onMouseEnter={() => setMinimapHovered(true)}
        onMouseLeave={() => setMinimapHovered(false)}
        className="hidden md:flex fixed right-4 top-1/2 -translate-y-1/2 z-30 flex-col items-end gap-1.5 select-none"
      >
        <div className="flex flex-col items-end gap-1.5 rounded-xl border border-line bg-[var(--nt-popover)] px-2 py-2.5 shadow-ambient backdrop-blur-md">
          {onOpen && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={onOpen}
                  className="mb-0.5 flex h-5 w-5 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-hover hover:text-ink"
                  aria-label="展开右侧检查器"
                >
                  <ListTree size={12} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="left">展开上下文检查器</TooltipContent>
            </Tooltip>
          )}
          {(headings.length > 0 ? headings.slice(0, 20) : []).map((h) => {
            const isActive = activeHeadingId === h.id;
            const widthClass = h.level === 1 ? 'w-4' : h.level === 2 ? 'w-2.5' : 'w-1.5';
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => handleHeadingClick(h)}
                title={h.text}
                aria-label={`跳转到 ${h.text}`}
                className="group flex items-center justify-end py-0.5 pl-1"
              >
                <span
                  className={cn(
                    'block h-[2px] rounded-full transition-all',
                    isActive
                      ? 'w-5 bg-accent'
                      : cn(widthClass, 'bg-ink-subtle/40 group-hover:bg-ink/70'),
                  )}
                />
              </button>
            );
          })}
          {headings.length === 0 && (
            <div className="h-3 w-3 rounded-full border border-line-strong" />
          )}
        </div>

        {minimapHovered && (
          <div className="nt-popover absolute right-full top-1/2 mr-2.5 max-h-[340px] w-60 -translate-y-1/2 overflow-y-auto p-3 text-xs">
            <div className="mb-2 flex items-center justify-between border-b border-line pb-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted">
                章节快速导览
              </span>
              <span className="font-mono-tabular text-[10.5px] font-semibold text-accent">
                {readingProgress}%
              </span>
            </div>
            {headings.length === 0 ? (
              <p className="py-3 text-center text-[11px] text-ink-subtle">暂无章节标题</p>
            ) : (
              <div className="space-y-0.5">
                {headings.map((h) => {
                  const isActive = activeHeadingId === h.id;
                  const indent = h.level === 1 ? 'pl-1.5' : h.level === 2 ? 'pl-4' : 'pl-6';
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => handleHeadingClick(h)}
                      className={cn(
                        'w-full truncate rounded-md py-1 pr-2 text-left transition-colors',
                        indent,
                        isActive
                          ? 'bg-accent-soft font-semibold text-accent'
                          : 'text-ink-muted hover:bg-hover hover:text-ink',
                      )}
                    >
                      {h.text}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <aside
      role="navigation"
      aria-label="文档大纲导航"
      className={cn(
        'sn-document-outline z-20 flex h-full w-[288px] shrink-0 flex-col border-l border-line bg-sidebar select-none',
        className,
      )}
    >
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
                    <X size={13} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>收起抽屉，切换右侧微缩刻度尺</TooltipContent>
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
          <div className="border-b border-line px-3.5 py-2.5">
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="font-medium text-ink">阅读进度</span>
              <span className="font-mono-tabular font-semibold text-accent">
                {readingProgress}%
              </span>
            </div>
            <div className="mb-1.5 h-[2px] w-full overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-accent transition-all duration-150"
                style={{ width: `${readingProgress}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10.5px] text-ink-subtle">
              <span className="flex items-center gap-1">
                <BookOpen size={10} />
                预计阅读 {estimatedReadTime} 分钟
              </span>
              <span className="font-mono-tabular">{headings.length} 章节</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 border-b border-line px-3 py-2">
            <div className="relative flex flex-1 items-center">
              <Search size={12} className="pointer-events-none absolute left-2.5 text-ink-subtle" />
              <input
                type="text"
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
                      : '在正文中使用 / 插入 H1 / H2 / H3 标题，此处将自动建立建筑标尺大纲'}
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
                        role="button"
                        tabIndex={0}
                        onClick={() => handleHeadingClick(heading)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleHeadingClick(heading);
                          }
                        }}
                        className={cn(
                          'group relative flex cursor-pointer items-center gap-1.5 rounded-md py-1.5 pr-2 text-xs transition-colors',
                          levelIndentClass,
                          isActive
                            ? 'bg-accent-soft font-medium text-accent'
                            : 'text-ink-muted hover:bg-hover hover:text-ink',
                        )}
                      >
                        {isActive && (
                          <span className="absolute -left-1.5 top-1.5 bottom-1.5 w-[2px] rounded-full bg-accent" />
                        )}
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
                        {isH2 && (
                          <button
                            type="button"
                            onClick={(e) => toggleH2Collapse(heading.id, e)}
                            className="rounded p-0.5 text-ink-subtle hover:text-ink"
                            title={isCollapsed ? '展开子章节' : '折叠子章节'}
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
          <div className="flex items-center justify-between border-t border-line px-3.5 py-2 text-[10px] text-ink-subtle">
            <span>点击快速直达正文</span>
            <span className="font-mono-tabular rounded bg-hover px-1.5 py-0.5 text-[9.5px] text-ink-muted">
              平滑定位
            </span>
          </div>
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
            <span className="font-mono-tabular text-[11px] text-ink-subtle">
              {visibleComments.length} 条
            </span>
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
                visibleComments.map((c) => (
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
                          {c.authorName || '协作者'}
                        </span>
                      </div>
                      <span className="font-mono-tabular shrink-0 text-[10px] text-ink-subtle">
                        {formatDateTime(c.createdAt)}
                      </span>
                    </div>

                    <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-ink-muted">
                      {c.content}
                    </p>

                    <div className="mt-2.5 flex items-center justify-end gap-1 border-t border-line pt-2">
                      <button
                        type="button"
                        disabled={commentBusy}
                        onClick={() => void handleToggleResolve(c.id)}
                        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-hover"
                      >
                        {c.isResolved ? <RotateCcw size={11} /> : <Check size={11} />}
                        <span>{c.isResolved ? '重新打开' : '标记解决'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={commentBusy}
                        onClick={() => void handleDeleteComment(c.id)}
                        className="inline-flex items-center rounded p-1 text-ink-subtle transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                        title="删除批注"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </ScrollArea>

          {/* Bottom Side-by-side Comment Composer */}
          {canEdit && (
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
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              )}
              <textarea
                rows={3}
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleSubmitComment();
                  }
                }}
                placeholder="撰写边注或审阅意见（Enter 发送）…"
                className="w-full resize-none rounded-md border border-line bg-surface p-2.5 text-xs leading-relaxed text-ink placeholder:text-ink-subtle focus:border-line-strong focus:outline-none focus:ring-2 focus:ring-accent-soft"
              />
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] text-ink-subtle">边读边评 · 实时同步</span>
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
                    value={snapshotNote}
                    onChange={(e) => setSnapshotNote(e.target.value)}
                    placeholder="填写里程碑摘要（如 v1.2 定稿）…"
                    className="h-8 text-xs"
                    autoFocus
                  />
                  <div className="flex justify-end gap-1.5">
                    <Button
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
                      保存节点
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
                    <div className="rounded-lg border border-accent-border bg-accent-soft/50 px-3 py-2">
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
  );
};
