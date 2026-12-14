import { FormEvent, MouseEvent as ReactMouseEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  FileText,
  FolderTree,
  ListTree,
  Lock,
  Menu,
  MessageSquare,
  Paperclip,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  AttachmentDto,
  CommentDto,
  DocumentDetailResponse,
  PublicShareMetadata,
  PublicShareTreeNodeDto,
} from '@syncnote/shared';
import {
  addShareComment,
  getShareAttachmentUrl,
  getShareAuthMeta,
  getShareComments,
  getShareMetadata,
  getShareTree,
  hasImageInAst,
  listShareAttachments,
  openShare,
  openShareDocument,
  refreshShareImages,
  resolveShareComment,
  shareHeaders,
} from '../services/publicShare';
import { API_BASE_URL } from '../services/apiClient';
import { ReadOnlyDocument } from './Editor/ReadOnlyDocument';
import { FormulaText } from './Editor/FormulaText';
import { DocEmblemIcon } from './Editor/emblems';
import { BrandMark } from './BrandMark';
import { Dialog, DialogContent, DialogTitle } from './ui';
import { formatApiErrorMessage } from '../lib/errorMessage';
import {
  ShareTreeBranch,
  buildPublicShareTree,
  buildShareChapterSearch,
  estimateReadingMetrics,
  extractAstHeadings,
  filterShareTreeBranches,
  findShareChapterContext,
  flattenShareTreeOrder,
  formatShareFileSize,
  parseShareChapterId,
} from './PublicShare/shareReaderHelpers';

function formatCommentTime(iso?: string): string {
  if (!iso) return '';
  const ts = new Date(iso);
  if (Number.isNaN(ts.getTime())) return '';
  return ts.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatDocUpdatedTime(iso?: string): string {
  if (!iso) return '';
  const ts = new Date(iso);
  if (Number.isNaN(ts.getTime())) return '';
  return ts.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

interface ShareTreeListProps {
  branches: ShareTreeBranch[];
  activeDocId: string;
  expandedIds: Set<string>;
  forceExpandAll: boolean;
  onToggleExpand: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  regionPrefix: string;
}

function ShareTreeList({
  branches,
  activeDocId,
  expandedIds,
  forceExpandAll,
  onToggleExpand,
  onSelectNode,
  regionPrefix,
}: ShareTreeListProps) {
  return (
    <ul className="space-y-0.5">
      {branches.map((branch) => {
        const hasChildren = branch.children.length > 0;
        const isExpanded = forceExpandAll || expandedIds.has(branch.id);
        const isActive = branch.id === activeDocId;
        const childRegionId = `${regionPrefix}-branch-${branch.id}`;

        return (
          <li key={branch.id}>
            <div className="flex items-center gap-0.5">
              {hasChildren ? (
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-controls={childRegionId}
                  aria-label={`${isExpanded ? '收起' : '展开'} ${branch.title || '章节'}`}
                  onClick={() => onToggleExpand(branch.id)}
                  className="flex h-6 w-5 shrink-0 items-center justify-center rounded text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]"
                >
                  {isExpanded ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
                </button>
              ) : (
                <span className="h-6 w-5 shrink-0" aria-hidden="true" />
              )}

              <button
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectNode(branch.id)}
                className={`group flex min-w-0 flex-1 items-center gap-1.5 rounded-r-md border-l-2 px-2 py-1.5 text-left text-[12.5px] transition-colors ${
                  isActive
                    ? 'border-[var(--nt-accent)] bg-[var(--nt-accent-soft)] font-semibold text-[var(--nt-ink)]'
                    : 'border-transparent text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]'
                }`}
              >
                <DocEmblemIcon icon={branch.icon} size={13} className="shrink-0 opacity-80" />
                <span className="min-w-0 flex-1 truncate">{branch.title || '无标题章节'}</span>
                {branch.isLocked && (
                  <Lock size={10.5} className="shrink-0 text-[var(--nt-accent)]" aria-label="已定稿" />
                )}
              </button>
            </div>

            {hasChildren && isExpanded && (
              <div id={childRegionId} className="ml-3.5 border-l border-[var(--nt-line)] pl-1.5">
                <ShareTreeList
                  branches={branch.children}
                  activeDocId={activeDocId}
                  expandedIds={expandedIds}
                  forceExpandAll={forceExpandAll}
                  onToggleExpand={onToggleExpand}
                  onSelectNode={onSelectNode}
                  regionPrefix={regionPrefix}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PublicSharePage({ token }: { token: string }) {
  const [metadata, setMetadata] = useState<PublicShareMetadata | null>(null);
  const [rootDocId, setRootDocId] = useState<string | null>(null);
  const [doc, setDoc] = useState<DocumentDetailResponse | null>(null);
  const [treeNodes, setTreeNodes] = useState<PublicShareTreeNodeDto[]>([]);
  const [treeSearch, setTreeSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [switchingDocId, setSwitchingDocId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileOutlineOpen, setMobileOutlineOpen] = useState(false);

  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [initialLoading, setInitialLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const [loadRetry, setLoadRetry] = useState(0);
  const [comments, setComments] = useState<CommentDto[]>([]);
  const [comment, setComment] = useState('');
  const [guestName, setGuestName] = useState('');
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [busyCommentId, setBusyCommentId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string>('');
  const [readingProgress, setReadingProgress] = useState<number>(0);

  const articleRef = useRef<HTMLElement | null>(null);
  const guestInputId = useId();
  const commentTextareaId = useId();
  const replyInputId = useId();
  const treeSearchId = useId();
  const mobileTreeSearchId = useId();
  const mobileOutlineRegionId = useId();

  const effectiveIncludeChildren = Boolean(
    metadata?.includeChildren ?? getShareAuthMeta(token)?.includeChildren,
  );
  const rawTreeBranches = useMemo(
    () => (effectiveIncludeChildren ? buildPublicShareTree(treeNodes) : []),
    [effectiveIncludeChildren, treeNodes],
  );
  const filteredTreeBranches = useMemo(
    () => filterShareTreeBranches(rawTreeBranches, treeSearch),
    [rawTreeBranches, treeSearch],
  );
  const flatChapters = useMemo(
    () => flattenShareTreeOrder(rawTreeBranches),
    [rawTreeBranches],
  );
  const hasDirectoryTree = effectiveIncludeChildren && flatChapters.length > 0;
  const chapterContext = useMemo(
    () => findShareChapterContext(flatChapters, doc?.id || rootDocId || ''),
    [flatChapters, doc?.id, rootDocId],
  );
  const headings = useMemo(
    () => extractAstHeadings(doc?.contentAst),
    [doc?.contentAst],
  );
  const readingMetrics = useMemo(
    () => estimateReadingMetrics(doc?.contentAst, doc?.contentMd),
    [doc?.contentAst, doc?.contentMd],
  );

  // 自动展开包含当前章节的祖先路径
  useEffect(() => {
    if (!chapterContext.trail.length) return;
    setExpandedIds((prev) => {
      const next = new Set(prev);
      for (const ancestor of chapterContext.trail) {
        next.add(ancestor.id);
      }
      return next;
    });
  }, [chapterContext.trail]);

  // 同步文档评论、附件以及嵌套图片签名地址
  useEffect(() => {
    if (!doc) return;
    let active = true;
    setReplyingToId(null);
    setReplyDraft('');
    setComments([]);
    setAttachments([]);
    if (metadata?.permission === 'COMMENT') {
      void getShareComments(token, doc.id).then((list) => { if (active) setComments(list); })
        .catch((err) => { if (active) setError(formatApiErrorMessage(err, '读取评论失败')); });
    }
    if (metadata?.allowExport) {
      void listShareAttachments(token, doc.id).then((list) => { if (active) setAttachments(list); })
        .catch((err) => { if (active) setError(formatApiErrorMessage(err, '读取附件失败')); });
    }
    if (hasImageInAst(doc.contentAst)) {
      void refreshShareImages(token, doc.contentAst).then((ast) => {
        if (active) setDoc((current) => (current && current.id === doc.id ? { ...current, contentAst: ast } : current));
      }).catch(() => {});
    }
    return () => { active = false; };
  }, [doc?.id, token, metadata?.permission, metadata?.allowExport]);

  // 为渲染后的标题分配确定性锚点 ID 与 tabindex="-1"，配合 IntersectionObserver 驱动 Scrollspy
  useEffect(() => {
    const articleEl = articleRef.current;
    if (!articleEl || !doc || headings.length === 0) {
      setActiveHeadingId('');
      return;
    }

    let observer: IntersectionObserver | null = null;
    const timer = window.setTimeout(() => {
      const domHeadings = Array.from(articleEl.querySelectorAll('h1, h2, h3')).filter(
        (el) => (el.textContent || '').trim().length > 0,
      ) as HTMLElement[];

      domHeadings.forEach((el, index) => {
        const mapped = headings[index];
        if (!mapped) return;
        el.id = mapped.id;
        el.tabIndex = -1;
        el.style.scrollMarginTop = '5rem';
      });

      setActiveHeadingId(headings[0]?.id || '');

      if (typeof IntersectionObserver === 'function' && domHeadings.length > 0) {
        observer = new IntersectionObserver(
          (entries) => {
            const visible = entries
              .filter((entry) => entry.isIntersecting)
              .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
            if (visible.length > 0 && visible[0].target.id) {
              setActiveHeadingId(visible[0].target.id);
            }
          },
          { rootMargin: '-14% 0px -72% 0px', threshold: 0 },
        );
        domHeadings.forEach((el) => observer?.observe(el));
      }
    }, 60);

    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
    };
  }, [doc?.id, doc?.contentAst, headings]);

  // 跟踪页面阅读进度条
  useEffect(() => {
    if (!doc || typeof window === 'undefined') {
      setReadingProgress(0);
      return;
    }
    const updateProgress = () => {
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      if (scrollable <= 20) {
        setReadingProgress(100);
        return;
      }
      const ratio = Math.min(1, Math.max(0, window.scrollY / scrollable));
      setReadingProgress(Math.round(ratio * 100));
    };
    updateProgress();
    window.addEventListener('scroll', updateProgress, { passive: true });
    return () => window.removeEventListener('scroll', updateProgress);
  }, [doc?.id]);

  const hydrateDirectorySession = useCallback(
    async (
      meta: PublicShareMetadata,
      verifiedRootDoc: DocumentDetailResponse,
      isCancelled: () => boolean,
    ) => {
      const resolvedRootId = meta.rootDocId || getShareAuthMeta(token)?.rootDocId || verifiedRootDoc.id;
      setRootDocId(resolvedRootId);
      const isTreeMode = Boolean(meta.includeChildren ?? getShareAuthMeta(token)?.includeChildren);
      if (!isTreeMode) {
        setTreeNodes([]);
        setDoc(verifiedRootDoc);
        return;
      }

      const nodes = await getShareTree(token).catch(() => [] as PublicShareTreeNodeDto[]);
      if (isCancelled()) return;
      setTreeNodes(nodes);

      const requestedChapterId = parseShareChapterId(window.location.search);
      const hasRequestedNode = Boolean(
        requestedChapterId && nodes.some((node) => node.id === requestedChapterId),
      );
      if (requestedChapterId && hasRequestedNode && requestedChapterId !== verifiedRootDoc.id) {
        try {
          const targetDoc = await openShareDocument(token, requestedChapterId);
          if (!isCancelled()) {
            setDoc(targetDoc);
            return;
          }
        } catch {
          // 目标章节无权或已不可访问时回落根目录主页
        }
      }
      if (!isCancelled()) {
        setDoc(verifiedRootDoc);
      }
    },
    [token],
  );

  useEffect(() => {
    let active = true;
    const isCancelled = () => !active;
    setInitialLoading(true);
    setError('');
    getShareMetadata(token)
      .then(async (meta) => {
        if (!active) return;
        setMetadata(meta);
        if (!meta.hasPassword) {
          const rootDocument = await openShare(token);
          if (active) {
            await hydrateDirectorySession(meta, rootDocument, isCancelled);
          }
        }
      })
      .catch((err) => {
        if (active) setError(formatApiErrorMessage(err, '分享链接无法访问'));
      })
      .finally(() => {
        if (active) setInitialLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, loadRetry, hydrateDirectorySession]);

  const selectChapter = useCallback(
    async (targetDocId: string, options?: { skipPushState?: boolean }) => {
      if (!targetDocId || targetDocId === doc?.id || switchingDocId) return;
      setSwitchingDocId(targetDocId);
      setError('');
      try {
        const nextDoc = await openShareDocument(token, targetDocId);
        setDoc(nextDoc);
        setMobileNavOpen(false);
        setMobileOutlineOpen(false);
        if (!options?.skipPushState) {
          const nextSearch = buildShareChapterSearch(window.location.search, targetDocId, rootDocId);
          const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
          window.history.pushState({ docId: targetDocId }, '', nextUrl);
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        setError(formatApiErrorMessage(err, '切换章节失败或该文档不可访问'));
      } finally {
        setSwitchingDocId(null);
      }
    },
    [doc?.id, switchingDocId, token, rootDocId],
  );

  // 响应浏览器前进/后退切换 ?doc= 章节
  useEffect(() => {
    if (!hasDirectoryTree) return;
    const handlePopState = () => {
      const targetId = parseShareChapterId(window.location.search) || rootDocId;
      if (targetId && targetId !== doc?.id) {
        void selectChapter(targetId, { skipPushState: true });
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [hasDirectoryTree, rootDocId, doc?.id, selectChapter]);

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (verifying) return;
    setVerifying(true);
    setError('');
    try {
      const rootDocument = await openShare(token, password);
      setPassword('');
      if (metadata) {
        await hydrateDirectorySession(metadata, rootDocument, () => false);
      } else {
        setDoc(rootDocument);
      }
    } catch (err) {
      setError(formatApiErrorMessage(err, '验证失败'));
    } finally {
      setVerifying(false);
    }
  };

  const toggleTreeExpand = (nodeId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const handleOutlineJump = (event: ReactMouseEvent<HTMLAnchorElement>, headingId: string) => {
    event.preventDefault();
    const target = document.getElementById(headingId);
    if (!target) return;
    setActiveHeadingId(headingId);
    setMobileOutlineOpen(false);
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  };

  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    if (!doc || !comment.trim() || submittingComment) return;
    setSubmittingComment(true);
    setError('');
    try {
      await addShareComment(token, doc.id, comment.trim(), guestName.trim() || undefined);
      setComment('');
      setComments(await getShareComments(token, doc.id));
    } catch (err) {
      setError(formatApiErrorMessage(err, '评论提交失败，请稍后重试'));
    } finally {
      setSubmittingComment(false);
    }
  };

  const submitReply = async (event: FormEvent, parentId: string) => {
    event.preventDefault();
    const content = replyDraft.trim();
    if (!doc || !content || busyCommentId) return;
    setBusyCommentId(parentId);
    setError('');
    try {
      await addShareComment(token, doc.id, content, guestName.trim() || undefined, parentId);
      setReplyDraft('');
      setReplyingToId(null);
      setComments(await getShareComments(token, doc.id));
    } catch (err) {
      setError(formatApiErrorMessage(err, '回复提交失败，请稍后重试'));
    } finally {
      setBusyCommentId(null);
    }
  };

  const toggleCommentResolve = async (item: CommentDto) => {
    if (!doc || busyCommentId) return;
    setBusyCommentId(item.id);
    setError('');
    try {
      await resolveShareComment(token, item.id, !item.isResolved);
      setComments(await getShareComments(token, doc.id));
    } catch (err) {
      setError(formatApiErrorMessage(err, '更新评论状态失败，请稍后重试'));
    } finally {
      setBusyCommentId(null);
    }
  };

  const downloadAttachment = async (file: AttachmentDto) => {
    try {
      const link = document.createElement('a');
      link.href = await getShareAttachmentUrl(token, file.id);
      link.download = file.filename;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    } catch (err) {
      setError(formatApiErrorMessage(err, '下载附件失败'));
    }
  };

  const exportFile = async (format: string) => {
    if (!doc || exportingFormat) return;
    setExportingFormat(format);
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}/documents/${encodeURIComponent(doc.id)}/export?format=${format}`, {
        headers: shareHeaders(token),
      });
      if (!response.ok) {
        let message = response.status === 429 ? '操作过于频繁，请稍后重试' : '导出失败或分享权限已失效';
        try {
          const payload = await response.json();
          if (payload?.message) {
            message = Array.isArray(payload.message) ? payload.message.join('；') : String(payload.message);
          }
        } catch {}
        throw new Error(message);
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `${doc.title || 'noter-share-doc'}.${format === 'markdown' ? 'md' : format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(formatApiErrorMessage(err, '导出失败'));
    } finally {
      setExportingFormat(null);
    }
  };

  const protectCopy = Boolean(metadata?.disableCopy || !metadata?.allowExport);
  const currentTitle = doc?.title || metadata?.title || '无标题文档';

  return (
    <div className="noter-share-print min-h-screen bg-[var(--nt-surface)] text-[var(--nt-ink)]">
      {/* Top Help-Center Site Navbar */}
      <header
        aria-label="公开知识库导航"
        className="print:hidden sticky top-0 z-30 border-b border-[var(--nt-line)] bg-[var(--nt-canvas)]/95 backdrop-blur-sm"
      >
        <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {hasDirectoryTree && doc && (
              <button
                type="button"
                aria-label="打开章节目录"
                aria-expanded={mobileNavOpen}
                onClick={() => setMobileNavOpen(true)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--nt-line)] bg-[var(--nt-surface)] text-[var(--nt-ink)] hover:bg-[var(--nt-hover)] lg:hidden"
              >
                <Menu size={15} aria-hidden="true" />
              </button>
            )}
            <div className="flex items-center gap-2 shrink-0">
              <BrandMark className="h-5 w-5" />
              <span className="text-xs font-semibold tracking-wide text-[var(--nt-ink)]">
                {effectiveIncludeChildren ? 'Noter 知识库站点' : 'Noter 公开文档'}
              </span>
            </div>
            {metadata?.title && (
              <div className="hidden min-w-0 items-center gap-1.5 text-xs text-[var(--nt-muted)] sm:flex">
                <span aria-hidden="true">/</span>
                <span className="max-w-[220px] truncate font-medium text-[var(--nt-ink)]">
                  {metadata.title}
                </span>
                {hasDirectoryTree && doc && doc.id !== rootDocId && (
                  <>
                    <span aria-hidden="true">/</span>
                    <span className="max-w-[180px] truncate text-[var(--nt-accent)]">
                      {doc.title || '无标题章节'}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {doc && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--nt-line)] bg-[var(--nt-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nt-muted)]">
                {metadata?.permission === 'COMMENT' ? '可批注反馈' : '只读站点'}
              </span>
            )}
            {doc?.isLocked && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--nt-accent-border)] bg-[var(--nt-accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nt-accent)]">
                <ShieldCheck size={11} aria-hidden="true" />
                <span>已定稿基准</span>
              </span>
            )}
            {protectCopy && doc && (
              <span className="hidden items-center gap-1 rounded-full border border-[var(--nt-line)] bg-[var(--nt-surface)] px-2.5 py-0.5 text-[11px] text-[var(--nt-muted)] sm:inline-flex">
                <Lock size={11} aria-hidden="true" />
                <span>防复制保护</span>
              </span>
            )}
            {doc && metadata?.allowExport && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--nt-line)] bg-[var(--nt-surface)] px-2.5 text-[11.5px] font-medium text-[var(--nt-ink)] transition-colors hover:bg-[var(--nt-hover)]"
                >
                  <Printer size={12} aria-hidden="true" />
                  <span className="hidden sm:inline">打印</span>
                </button>
                {(['markdown', 'html', 'pdf', 'docx'] as const).map((format) => {
                  const isBusy = exportingFormat === format;
                  const label = format === 'docx' ? 'Word' : format === 'markdown' ? 'MD' : format.toUpperCase();
                  return (
                    <button
                      key={format}
                      type="button"
                      disabled={exportingFormat !== null}
                      onClick={() => void exportFile(format)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--nt-line)] bg-[var(--nt-surface)] px-2 text-[11px] font-medium text-[var(--nt-ink)] transition-colors hover:border-[var(--nt-accent)] hover:bg-[var(--nt-accent-soft)] hover:text-[var(--nt-accent)] disabled:opacity-50"
                    >
                      <Download size={11} aria-hidden="true" />
                      <span>{isBusy ? '导出中' : label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="mx-auto w-full max-w-[1380px] px-4 py-6 sm:px-6 lg:px-8">
        {error && (
          <div
            role="alert"
            className="mx-auto mb-5 flex max-w-3xl items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400"
          >
            <span>{error}</span>
            {!metadata && !initialLoading && (
              <button
                type="button"
                onClick={() => setLoadRetry((n) => n + 1)}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-rose-500/30 px-2.5 py-1 text-[11px] font-medium hover:bg-rose-500/15"
              >
                <RefreshCw size={11} aria-hidden="true" />
                <span>重试</span>
              </button>
            )}
          </div>
        )}

        {initialLoading && (
          <div className="mx-auto max-w-3xl rounded-2xl border border-[var(--nt-line)] bg-[var(--nt-canvas)] p-8 text-xs text-[var(--nt-muted)] shadow-[var(--nt-shadow)]">
            <p role="status" aria-live="polite">正在加载知识库外链内容…</p>
          </div>
        )}

        {/* Password Verification Gate */}
        {!doc && !initialLoading && metadata?.hasPassword && (
          <section className="mx-auto mt-6 max-w-lg rounded-2xl border border-[var(--nt-line)] bg-[var(--nt-canvas)] p-7 sm:p-10 shadow-[var(--nt-shadow)]">
            <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-[var(--nt-accent-border)] bg-[var(--nt-accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nt-accent)]">
              <Lock size={11.5} aria-hidden="true" />
              <span>{metadata.includeChildren ? '目录级帮助中心 · 访问密码验证' : '受保护的知识库外链'}</span>
            </div>
            <h1 className="font-serif-editorial text-2xl font-bold tracking-tight text-[var(--nt-ink)]">
              {metadata.title || '无标题分享文档'}
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-[var(--nt-muted)]">
              该外链已启用密码保护。请输入分享人提供的访问口令后阅读完整内容。
            </p>
            <form onSubmit={verify} className="mt-5 flex flex-col gap-3 sm:flex-row">
              <label htmlFor="public-share-password" className="sr-only">
                访问密码
              </label>
              <input
                aria-label="分享密码"
                id="public-share-password"
                name="public-share-password"
                autoComplete="current-password"
                autoCorrect="off"
                spellCheck={false}
                className="nt-input flex-1 px-3.5 py-2 text-sm"
                type="password"
                placeholder="请输入访问密码..."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                disabled={verifying}
                className="rounded-lg bg-[var(--nt-accent-btn)] px-5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[var(--nt-accent-btn-hover)] disabled:opacity-50"
              >
                {verifying ? '验证中…' : '验证并进入'}
              </button>
            </form>
          </section>
        )}

        {/* Knowledge Base Reading Workspace */}
        {doc && (
          <div className="flex items-start gap-7">
            {/* Desktop Left Chapter Tree (Directory Help Center) */}
            {hasDirectoryTree && (
              <aside
                aria-label="帮助中心目录栏"
                className="print:hidden hidden w-[264px] shrink-0 lg:block sticky top-16"
              >
                <div className="rounded-xl border border-[var(--nt-line)] bg-[var(--nt-canvas)] p-3 shadow-[var(--nt-shadow)]">
                  <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--nt-ink)]">
                      <FolderTree size={13.5} className="text-[var(--nt-accent)]" aria-hidden="true" />
                      <span>站点章节目录</span>
                    </span>
                    <span className="font-mono-tabular rounded bg-[var(--nt-surface)] px-1.5 py-0.5 text-[10.5px] text-[var(--nt-muted)]">
                      {flatChapters.length} 篇
                    </span>
                  </div>

                  <div className="relative mb-2.5">
                    <label htmlFor={treeSearchId} className="sr-only">
                      筛选站点章节
                    </label>
                    <Search
                      size={12.5}
                      aria-hidden="true"
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--nt-muted)]"
                    />
                    <input
                      id={treeSearchId}
                      type="search"
                      autoCorrect="off"
                      spellCheck={false}
                      value={treeSearch}
                      onChange={(e) => setTreeSearch(e.target.value)}
                      placeholder="筛选章节标题…"
                      className="nt-input w-full py-1.5 pl-7 pr-2 text-xs"
                    />
                  </div>

                  <nav aria-label="帮助中心章节目录" className="max-h-[calc(100dvh-12rem)] overflow-y-auto overscroll-contain pr-0.5">
                    {filteredTreeBranches.length > 0 ? (
                      <ShareTreeList
                        branches={filteredTreeBranches}
                        activeDocId={doc.id}
                        expandedIds={expandedIds}
                        forceExpandAll={treeSearch.trim().length > 0}
                        onToggleExpand={toggleTreeExpand}
                        onSelectNode={(id) => void selectChapter(id)}
                        regionPrefix="desktop-tree"
                      />
                    ) : (
                      <p className="py-5 text-center text-xs text-[var(--nt-muted)]">未匹配到相关章节</p>
                    )}
                  </nav>
                </div>
              </aside>
            )}

            {/* Center Document Canvas */}
            <main className="min-w-0 flex-1">
              <div className="mx-auto max-w-3xl rounded-2xl border border-[var(--nt-line)] bg-[var(--nt-canvas)] p-6 sm:p-10 shadow-[var(--nt-shadow)]">
                {/* Chapter Breadcrumb Trail (Directory mode) */}
                {hasDirectoryTree && chapterContext.trail.length > 1 && (
                  <nav aria-label="章节路径" className="print:hidden mb-4 flex flex-wrap items-center gap-1 text-xs text-[var(--nt-muted)]">
                    {chapterContext.trail.map((item, idx) => {
                      const isLast = idx === chapterContext.trail.length - 1;
                      return (
                        <span key={item.id} className="inline-flex items-center gap-1">
                          {idx > 0 && <ChevronRight size={12} aria-hidden="true" />}
                          {isLast ? (
                            <span aria-current="page" className="font-medium text-[var(--nt-ink)]">
                              {item.title || '无标题章节'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void selectChapter(item.id)}
                              className="rounded px-1 py-0.5 hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]"
                            >
                              {item.title || '无标题章节'}
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </nav>
                )}

                {/* Knowledge Base Document Title & Metadata */}
                <header className="mb-6 border-b border-[var(--nt-line)] pb-5">
                  <div className="flex items-start gap-3">
                    {doc.icon && (
                      <span className="mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--nt-line)] bg-[var(--nt-surface)] text-[var(--nt-ink)]">
                        <DocEmblemIcon icon={doc.icon} size={20} />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <h1 className="font-serif-editorial text-2xl sm:text-3xl font-bold tracking-tight text-[var(--nt-ink)]">
                        {currentTitle}
                      </h1>
                    </div>
                  </div>

                  <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--nt-muted)]">
                    {doc.isLocked && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--nt-accent-border)] bg-[var(--nt-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--nt-accent)]">
                        <ShieldCheck size={11.5} aria-hidden="true" />
                        <span>已定稿权威基准</span>
                      </span>
                    )}
                    {doc.updatedAt && (
                      <span className="inline-flex items-center gap-1 font-mono-tabular">
                        <Clock size={12} aria-hidden="true" />
                        <span>更新于 {formatDocUpdatedTime(doc.updatedAt)}</span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 font-mono-tabular">
                      <BookOpen size={12} aria-hidden="true" />
                      <span>
                        {readingMetrics.wordCount} 字 · 约 {readingMetrics.readingMinutes} 分钟阅读
                      </span>
                    </span>
                    {hasDirectoryTree && chapterContext.currentIndex >= 0 && (
                      <span className="font-mono-tabular text-[11px] text-[var(--nt-muted)]">
                        第 {chapterContext.currentIndex + 1} / {flatChapters.length} 章
                      </span>
                    )}
                  </div>

                  {switchingDocId && (
                    <p role="status" aria-live="polite" className="mt-2 text-xs text-[var(--nt-accent)]">
                      正在加载章节正文…
                    </p>
                  )}
                </header>

                {/* Mobile/Tablet Collapsible On-This-Page Outline (< xl) */}
                {headings.length > 0 && (
                  <div className="print:hidden mb-6 rounded-xl border border-[var(--nt-line)] bg-[var(--nt-surface)] xl:hidden">
                    <button
                      type="button"
                      aria-expanded={mobileOutlineOpen}
                      aria-controls={mobileOutlineRegionId}
                      onClick={() => setMobileOutlineOpen((prev) => !prev)}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--nt-ink)]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <ListTree size={13.5} className="text-[var(--nt-accent)]" aria-hidden="true" />
                        <span>本页目录大纲 ({headings.length})</span>
                      </span>
                      {mobileOutlineOpen ? (
                        <ChevronDown size={14} aria-hidden="true" />
                      ) : (
                        <ChevronRight size={14} aria-hidden="true" />
                      )}
                    </button>
                    {mobileOutlineOpen && (
                      <nav
                        id={mobileOutlineRegionId}
                        aria-label="移动端本页目录"
                        className="border-t border-[var(--nt-line)] px-3.5 py-2.5 space-y-1"
                      >
                        {headings.map((heading) => {
                          const isCurrent = activeHeadingId === heading.id;
                          return (
                            <a
                              key={heading.id}
                              href={`#${heading.id}`}
                              aria-current={isCurrent ? 'true' : undefined}
                              onClick={(e) => handleOutlineJump(e, heading.id)}
                              style={{ paddingLeft: `${(heading.level - 1) * 12 + 8}px` }}
                              className={`block rounded-r border-l-2 py-1 pr-2 text-xs transition-colors ${
                                isCurrent
                                  ? 'border-[var(--nt-accent)] bg-[var(--nt-accent-soft)] font-semibold text-[var(--nt-ink)]'
                                  : 'border-transparent text-[var(--nt-muted)] hover:text-[var(--nt-ink)]'
                              }`}
                            >
                              {heading.text}
                            </a>
                          );
                        })}
                      </nav>
                    )}
                  </div>
                )}

                {/* Document Read-Only Content */}
                <article
                  ref={articleRef}
                  data-share-print-allowed={Boolean(metadata?.allowExport)}
                  className={`break-words text-sm sm:text-base leading-relaxed text-[var(--nt-ink)] font-normal transition-opacity ${
                    switchingDocId ? 'opacity-60' : 'opacity-100'
                  } ${protectCopy ? 'select-none' : ''}`}
                  onCopy={protectCopy ? (event) => event.preventDefault() : undefined}
                  onContextMenu={protectCopy ? (event) => event.preventDefault() : undefined}
                >
                  {doc.contentAst?.content?.length ? (
                    <ReadOnlyDocument ast={doc.contentAst} />
                  ) : (
                    <FormulaText text={doc.contentMd || '此文档暂无正文。'} />
                  )}
                </article>

                {/* Prev / Next Chapter Navigation */}
                {hasDirectoryTree && (chapterContext.prev || chapterContext.next) && (
                  <nav
                    aria-label="章节翻页"
                    className="print:hidden mt-10 grid grid-cols-1 gap-3 border-t border-[var(--nt-line)] pt-6 sm:grid-cols-2"
                  >
                    {chapterContext.prev ? (
                      <button
                        type="button"
                        disabled={Boolean(switchingDocId)}
                        onClick={() => void selectChapter(chapterContext.prev!.id)}
                        className="group flex flex-col items-start gap-1 rounded-xl border border-[var(--nt-line)] bg-[var(--nt-surface)] p-3.5 text-left transition-colors hover:border-[var(--nt-accent)] hover:bg-[var(--nt-accent-soft)]/40 disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--nt-muted)] group-hover:text-[var(--nt-accent)]">
                          <ArrowLeft size={12} aria-hidden="true" />
                          <span>上一章</span>
                        </span>
                        <span className="w-full truncate text-sm font-semibold text-[var(--nt-ink)]">
                          {chapterContext.prev.title || '无标题章节'}
                        </span>
                      </button>
                    ) : (
                      <div aria-hidden="true" />
                    )}

                    {chapterContext.next && (
                      <button
                        type="button"
                        disabled={Boolean(switchingDocId)}
                        onClick={() => void selectChapter(chapterContext.next!.id)}
                        className="group flex flex-col items-end gap-1 rounded-xl border border-[var(--nt-line)] bg-[var(--nt-surface)] p-3.5 text-right transition-colors hover:border-[var(--nt-accent)] hover:bg-[var(--nt-accent-soft)]/40 disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--nt-muted)] group-hover:text-[var(--nt-accent)]">
                          <span>下一章</span>
                          <ArrowRight size={12} aria-hidden="true" />
                        </span>
                        <span className="w-full truncate text-sm font-semibold text-[var(--nt-ink)]">
                          {chapterContext.next.title || '无标题章节'}
                        </span>
                      </button>
                    )}
                  </nav>
                )}

                {/* Exportable Attachments */}
                {metadata?.allowExport && attachments.length > 0 && (
                  <section className="print:hidden mt-8 border-t border-[var(--nt-line)] pt-6" aria-label="分享附件">
                    <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-[var(--nt-ink)]">
                      <Paperclip size={14} className="text-[var(--nt-accent)]" aria-hidden="true" />
                      <span>文档附件 ({attachments.length})</span>
                    </h2>
                    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {attachments.map((file) => (
                        <li key={file.id}>
                          <button
                            type="button"
                            onClick={() => void downloadAttachment(file)}
                            className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-[var(--nt-line)] bg-[var(--nt-surface)] px-3 py-2.5 text-left text-xs transition-colors hover:border-[var(--nt-accent)] hover:bg-[var(--nt-accent-soft)]/30"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <FileText size={14} className="shrink-0 text-[var(--nt-accent)]" aria-hidden="true" />
                              <span className="truncate font-medium text-[var(--nt-ink)]">{file.filename}</span>
                            </span>
                            <span className="shrink-0 font-mono-tabular text-[11px] text-[var(--nt-muted)]">
                              {formatShareFileSize(file.fileSize)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Guest & Member Discussion */}
                {metadata?.permission === 'COMMENT' && (
                  <section className="print:hidden mt-10 border-t border-[var(--nt-line)] pt-6" aria-label="分享讨论">
                    <h2 className="mb-4 text-base font-bold text-[var(--nt-ink)]">讨论与留言 ({comments.length})</h2>
                    <div className="mb-6 space-y-3">
                      {comments.length === 0 ? (
                        <p className="text-xs text-[var(--nt-muted)]">暂无留言，欢迎在此发表你的观点。</p>
                      ) : (
                        comments.map((item) => (
                          <div key={item.id} className="rounded-xl border border-[var(--nt-line)] bg-[var(--nt-surface)] p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="truncate font-semibold text-[var(--nt-accent)]">
                                  {item.authorName || item.guestName || '外链访客'}
                                </span>
                                {item.isGuest && (
                                  <span className="rounded bg-[var(--nt-accent-soft)] px-1.5 py-0.5 text-[10px] text-[var(--nt-accent)]">
                                    外部访客
                                  </span>
                                )}
                                {item.isResolved && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                                    <Check size={10} />
                                    <span>已解决</span>
                                  </span>
                                )}
                              </div>
                              {item.createdAt && (
                                <span className="shrink-0 font-mono-tabular text-[10.5px] text-ink-subtle">
                                  {formatCommentTime(item.createdAt)}
                                </span>
                              )}
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[var(--nt-ink)]">{item.content}</p>
                            {item.replies && item.replies.length > 0 && (
                              <div className="mt-2.5 space-y-2 border-l-2 border-line pl-3">
                                {item.replies.map((reply) => (
                                  <div key={reply.id} className="text-[11.5px]">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-medium text-ink">
                                        {reply.authorName || reply.guestName || '协作者'}
                                      </span>
                                      {reply.createdAt && (
                                        <span className="font-mono-tabular text-[10px] text-ink-subtle">
                                          {formatCommentTime(reply.createdAt)}
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-0.5 whitespace-pre-wrap text-ink-muted">{reply.content}</p>
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-[var(--nt-line)] pt-2">
                              <button
                                type="button"
                                aria-expanded={replyingToId === item.id}
                                disabled={busyCommentId === item.id}
                                onClick={() => {
                                  setReplyingToId((prev) => (prev === item.id ? null : item.id));
                                  setReplyDraft('');
                                }}
                                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)] disabled:opacity-50"
                              >
                                <MessageSquare size={11} />
                                <span>{replyingToId === item.id ? '收起回复' : '回复'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyCommentId === item.id}
                                onClick={() => void toggleCommentResolve(item)}
                                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--nt-accent)] hover:bg-[var(--nt-accent-soft)] disabled:opacity-50"
                              >
                                {item.isResolved ? <RotateCcw size={11} /> : <Check size={11} />}
                                <span>{item.isResolved ? '重新打开' : '标记解决'}</span>
                              </button>
                            </div>
                            {replyingToId === item.id && (
                              <form
                                onSubmit={(e) => void submitReply(e, item.id)}
                                className="mt-2 flex items-center gap-2 border-t border-[var(--nt-line)] pt-2"
                              >
                                <label htmlFor={`${replyInputId}-${item.id}`} className="sr-only">
                                  回复 {item.authorName || item.guestName || '外链访客'}
                                </label>
                                <input
                                  id={`${replyInputId}-${item.id}`}
                                  type="text"
                                  value={replyDraft}
                                  onChange={(e) => setReplyDraft(e.target.value)}
                                  maxLength={10000}
                                  placeholder="输入回复内容…"
                                  className="nt-input flex-1 px-2.5 py-1.5 text-xs"
                                  required
                                />
                                <button
                                  type="submit"
                                  disabled={busyCommentId === item.id || !replyDraft.trim()}
                                  className="inline-flex items-center gap-1 rounded-md bg-[var(--nt-accent-btn)] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[var(--nt-accent-btn-hover)] disabled:opacity-50"
                                >
                                  <Send size={11} />
                                  <span>{busyCommentId === item.id ? '发送中…' : '发送'}</span>
                                </button>
                              </form>
                            )}
                          </div>
                        ))
                      )}
                    </div>

                    <form onSubmit={submitComment} className="flex flex-col gap-2">
                      <div className="flex flex-col gap-1">
                        <label htmlFor={guestInputId} className="text-[11px] font-medium text-[var(--nt-muted)]">
                          访客昵称（可选）
                        </label>
                        <input
                          id={guestInputId}
                          type="text"
                          autoCorrect="off"
                          maxLength={50}
                          value={guestName}
                          onChange={(event) => setGuestName(event.target.value)}
                          placeholder="默认显示为外链访客"
                          className="nt-input w-full px-3 py-1.5 text-xs sm:w-64"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor={commentTextareaId} className="text-[11px] font-medium text-[var(--nt-muted)]">
                          评论内容
                        </label>
                        <textarea
                          id={commentTextareaId}
                          value={comment}
                          onChange={(event) => setComment(event.target.value)}
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Enter' &&
                              (e.ctrlKey || e.metaKey) &&
                              !e.nativeEvent.isComposing &&
                              e.keyCode !== 229
                            ) {
                              e.preventDefault();
                              e.currentTarget.form?.requestSubmit();
                            }
                          }}
                          required
                          maxLength={10000}
                          placeholder="写下你的想法或提问..."
                          className="nt-input min-h-[80px] w-full resize-y rounded-xl p-3 text-xs"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={submittingComment || !comment.trim()}
                          className="rounded-lg bg-[var(--nt-accent-btn)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[var(--nt-accent-btn-hover)] disabled:opacity-50"
                        >
                          {submittingComment ? '正在提交…' : '发表评论'}
                        </button>
                      </div>
                    </form>
                  </section>
                )}
              </div>
            </main>

            {/* Desktop Right On-This-Page Scrollspy Outline */}
            {headings.length > 0 && (
              <aside
                aria-label="本页大纲"
                className="print:hidden hidden w-[224px] shrink-0 xl:block sticky top-16"
              >
                <div className="space-y-3 rounded-xl border border-[var(--nt-line)] bg-[var(--nt-canvas)] p-3.5 shadow-[var(--nt-shadow)]">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--nt-ink)]">
                        <ListTree size={13} className="text-[var(--nt-accent)]" aria-hidden="true" />
                        <span>本页目录</span>
                      </span>
                      <span className="font-mono-tabular text-[11px] text-[var(--nt-muted)]">
                        {readingProgress}%
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--nt-surface)]">
                      <div
                        className="h-full bg-[var(--nt-accent)] transition-[width] duration-150"
                        style={{ width: `${readingProgress}%` }}
                      />
                    </div>
                  </div>

                  <nav
                    aria-label="本页标题目录"
                    className="max-h-[calc(100dvh-11.5rem)] overflow-y-auto overscroll-contain border-l border-[var(--nt-line)] space-y-0.5"
                  >
                    {headings.map((heading) => {
                      const isActive = activeHeadingId === heading.id;
                      return (
                        <a
                          key={heading.id}
                          href={`#${heading.id}`}
                          aria-current={isActive ? 'true' : undefined}
                          onClick={(e) => handleOutlineJump(e, heading.id)}
                          style={{ paddingLeft: `${(heading.level - 1) * 10 + 10}px` }}
                          className={`-ml-px block rounded-r border-l-2 py-1 pr-2 text-xs leading-snug transition-colors ${
                            isActive
                              ? 'border-[var(--nt-accent)] bg-[var(--nt-accent-soft)]/50 font-semibold text-[var(--nt-ink)]'
                              : 'border-transparent text-[var(--nt-muted)] hover:text-[var(--nt-ink)]'
                          }`}
                        >
                          <span className="line-clamp-2">{heading.text}</span>
                        </a>
                      );
                    })}
                  </nav>
                </div>
              </aside>
            )}
          </div>
        )}
      </div>

      {/* Mobile / Tablet Accessible Chapter Drawer (Dialog) */}
      {hasDirectoryTree && doc && (
        <Dialog open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <DialogContent
            className="left-0 top-0 h-[100svh] w-[min(22rem,85dvw)] max-w-none translate-x-0 translate-y-0 rounded-none rounded-r-2xl p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
              <DialogTitle className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <FolderTree size={14} className="text-accent" aria-hidden="true" />
                <span>站点章节目录</span>
              </DialogTitle>
              <button
                type="button"
                aria-label="关闭章节目录"
                onClick={() => setMobileNavOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-hover hover:text-ink"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="relative">
              <label htmlFor={mobileTreeSearchId} className="sr-only">
                筛选站点章节
              </label>
              <Search
                size={12.5}
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-subtle"
              />
              <input
                id={mobileTreeSearchId}
                type="search"
                autoCorrect="off"
                spellCheck={false}
                value={treeSearch}
                onChange={(e) => setTreeSearch(e.target.value)}
                placeholder="筛选章节标题…"
                className="nt-input w-full py-1.5 pl-7 pr-2 text-xs"
              />
            </div>

            <nav aria-label="移动端章节目录" className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
              {filteredTreeBranches.length > 0 ? (
                <ShareTreeList
                  branches={filteredTreeBranches}
                  activeDocId={doc.id}
                  expandedIds={expandedIds}
                  forceExpandAll={treeSearch.trim().length > 0}
                  onToggleExpand={toggleTreeExpand}
                  onSelectNode={(id) => void selectChapter(id)}
                  regionPrefix="mobile-tree"
                />
              ) : (
                <p className="py-6 text-center text-xs text-ink-muted">未匹配到相关章节</p>
              )}
            </nav>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
