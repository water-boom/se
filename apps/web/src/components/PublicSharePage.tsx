import { FormEvent, MouseEvent as ReactMouseEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  FolderTree,
  ListTree,
  Lock,
  Menu,
  MessageSquare,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  DocumentDetailResponse,
  PublicShareMetadata,
  PublicShareTreeNodeDto,
} from '@syncnote/shared';
import {
  getShareAuthMeta,
  getShareMetadata,
  getShareTree,
  hasImageInAst,
  openShare,
  openShareDocument,
  refreshShareImages,
} from '../services/publicShare';
import { ShareDiscussion } from './PublicShare/ShareDiscussion';
import { ShareAttachments, ShareExport } from './PublicShare/ShareFiles';
import './PublicShare/reader.css';
import { ReadOnlyDocument } from './Editor/ReadOnlyDocument';
import { FormulaText } from './Editor/FormulaText';
import { DocEmblemIcon } from './Editor/emblems';
import { BrandMark } from './BrandMark';
import { Button, Input, Dialog, DialogContent, DialogTitle } from './ui';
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
  parseShareChapterId,
} from './PublicShare/shareReaderHelpers';

// Use the true history entry's key when available. Fragment links can occupy
// additional entries, so counting only chapter pushes cannot restore the cursor.
type ReaderNavigation = {
  currentEntry: { key: string } | null;
  entries: () => Array<{ key: string; sameDocument: boolean }>;
  traverseTo: (key: string) => { committed: Promise<unknown>; finished: Promise<unknown> };
};
const getReaderNavigation = () => (window as Window & { navigation?: ReaderNavigation }).navigation;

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
                  disabled={forceExpandAll}
                  className="flex h-8 w-6 shrink-0 items-center justify-center rounded text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]"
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
                className={`group flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-r-md border-l-2 px-2 py-1.5 text-left text-[13px] transition-colors ${
                  isActive
                    ? 'border-[var(--nt-accent)] bg-[var(--nt-accent-soft)] font-semibold text-[var(--nt-ink)]'
                    : 'border-transparent text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]'
                }`}
              >
                <DocEmblemIcon icon={branch.icon} size={13} className="shrink-0 opacity-80" />
                <span className="min-w-0 flex-1 line-clamp-2 [overflow-wrap:anywhere]" title={branch.title}>{branch.title || '无标题章节'}</span>
                {branch.isLocked && (
                  <Lock size={13} className="shrink-0 text-ink-muted" aria-label="已定稿" />
                )}
              </button>
            </div>

            {hasChildren && isExpanded && (
              <div id={childRegionId} className={branch.depth < 5 ? 'ml-3.5 border-l border-line pl-0.5' : ''}>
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
  return <PublicShareSession key={token} token={token} />;
}

function PublicShareSession({ token }: { token: string }) {
  const [metadata, setMetadata] = useState<PublicShareMetadata | null>(null);
  const [rootDocId, setRootDocId] = useState<string | null>(null);
  const [doc, setDoc] = useState<DocumentDetailResponse | null>(null);
  const [treeNodes, setTreeNodes] = useState<PublicShareTreeNodeDto[]>([]);
  const [treeSearch, setTreeSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [switchingDocId, setSwitchingDocId] = useState<string | null>(null);
  const [chapterSwitchBlocked, setChapterSwitchBlocked] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileOutlineOpen, setMobileOutlineOpen] = useState(false);

  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [initialLoading, setInitialLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [loadRetry, setLoadRetry] = useState(0);
  const [guestName, setGuestName] = useState('');
  const [activeHeadingId, setActiveHeadingId] = useState<string>('');
  const [readingProgress, setReadingProgress] = useState<number>(0);

  const activeRequest = useRef(0);
  const displayedHistory = useRef<{ docId: string; key: string } | null>(null);
  const hasUnsentDraft = useRef(false);
  const discussionWritePending = useRef(false);
  const onDraftChange = useCallback((dirty: boolean) => { hasUnsentDraft.current = dirty; }, []);
  const onWritePendingChange = useCallback((pending: boolean) => {
    discussionWritePending.current = pending;
    if (!pending) setChapterSwitchBlocked(false);
  }, []);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const articleRef = useRef<HTMLElement | null>(null);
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

  useEffect(() => {
    if (!doc) return;
    let active = true;
    if (hasImageInAst(doc.contentAst)) {
      void refreshShareImages(token, doc.contentAst).then((ast) => {
        if (active) setDoc((current) => (current && current.id === doc.id ? { ...current, contentAst: ast } : current));
      }).catch(() => {});
    }
    return () => { active = false; };
  }, [doc?.id, token]);

  // 为渲染后的标题分配确定性锚点 ID 与 tabindex="-1"，配合 IntersectionObserver 驱动 Scrollspy
  useEffect(() => {
    const articleEl = articleRef.current;
    if (!articleEl || !doc || headings.length === 0) {
      setActiveHeadingId('');
      return;
    }

    let observer: IntersectionObserver | null = null;
    const timer = window.setTimeout(() => {
      const domHeadings = Array.from(articleEl.querySelectorAll('h1, h2, h3, h4, h5, h6')).filter(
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

  useEffect(() => {
    if (!doc) return;
    document.title = (doc.title || '分享文档') + ' · Noter';
    const updateProgress = () => {
      const bounds = articleRef.current?.getBoundingClientRect();
      if (!bounds) return;
      // Reading progress is about the article, not the length of a later discussion.
      const beforeEnd = bounds.bottom - window.innerHeight;
      const range = bounds.bottom + window.scrollY - window.innerHeight;
      setReadingProgress(range <= 0 ? 100 : Math.round(Math.max(0, Math.min(1, 1 - beforeEnd / range)) * 100));
    };
    updateProgress();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateProgress) : null;
    if (articleRef.current) observer?.observe(articleRef.current);
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress);
    return () => {
      window.removeEventListener('scroll', updateProgress);
      window.removeEventListener('resize', updateProgress);
      observer?.disconnect();
    };
  }, [doc?.id, doc?.title]);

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

      const nodes = await getShareTree(token).catch(() => {
        if (!isCancelled()) setError('章节目录读取失败，当前只显示分享首页。');
        return [] as PublicShareTreeNodeDto[];
      });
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
        if (requestedChapterId && requestedChapterId !== resolvedRootId && nodes.length) {
          setError('此章节无法打开，已为你显示分享首页。');
          window.history.replaceState(null, '', window.location.pathname + buildShareChapterSearch(window.location.search, resolvedRootId, resolvedRootId));
        }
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

  const rememberDisplayedHistory = useCallback((docId: string) => {
    const key = getReaderNavigation()?.currentEntry?.key;
    if (key) displayedHistory.current = { docId, key };
  }, []);

  const restoreDisplayedHistory = useCallback((docId: string, currentRootId: string | null, run: number) => {
    const attemptedUrl = window.location.href;
    const restoreUrl = () => {
      if (activeRequest.current !== run || attemptedUrl !== window.location.href) return;
      const search = buildShareChapterSearch(window.location.search, docId, currentRootId);
      window.history.replaceState({ docId }, '', window.location.pathname + search);
    };
    const navigation = getReaderNavigation();
    const entry = displayedHistory.current;
    if (entry?.docId === docId && navigation?.currentEntry?.key !== entry.key
      && navigation?.entries().some((candidate) => candidate.key === entry.key && candidate.sameDocument)) {
      try {
        const result = navigation.traverseTo(entry.key);
        // Superseded traversals should not overwrite a user's later navigation.
        void result.committed.catch(restoreUrl);
        void result.finished.catch(() => {});
        return;
      } catch {
        // Some embedded browsers expose the API but do not allow traversal.
      }
    }
    restoreUrl();
  }, []);

  const selectChapter = useCallback(
    async (targetDocId: string, options?: { skipPushState?: boolean }) => {
      // A later click or history navigation must win, even if the first request finishes last.
      const requestId = ++activeRequest.current;
      setMobileNavOpen(false);
      setMobileOutlineOpen(false);
      if (!targetDocId || targetDocId === doc?.id) {
        if (targetDocId && options?.skipPushState) rememberDisplayedHistory(targetDocId);
        setSwitchingDocId(null);
        return;
      }
      const pending = discussionWritePending.current;
      if (pending || (hasUnsentDraft.current && !window.confirm('还有未发送的评论或回复。切换章节会丢弃草稿，仍要切换吗？'))) {
        if (pending) setChapterSwitchBlocked(true);
        if (options?.skipPushState && doc) {
          restoreDisplayedHistory(doc.id, rootDocId, requestId);
        }
        setSwitchingDocId(null);
        return;
      }
      setSwitchingDocId(targetDocId);
      setError('');
      try {
        const nextDoc = await openShareDocument(token, targetDocId);
        if (requestId !== activeRequest.current) return;
        setDoc(nextDoc);
        if (!options?.skipPushState) {
          const search = buildShareChapterSearch(window.location.search, targetDocId, rootDocId);
          window.history.pushState({ docId: targetDocId }, '', window.location.pathname + search);
        }
        rememberDisplayedHistory(nextDoc.id);
        window.scrollTo({ top: 0, behavior: 'instant' });
        window.requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }));
      } catch (err) {
        if (requestId !== activeRequest.current) return;
        if (options?.skipPushState && doc) {
          restoreDisplayedHistory(doc.id, rootDocId, requestId);
        }
        setError(formatApiErrorMessage(err, '切换章节失败或该文档不可访问'));
      } finally {
        if (requestId === activeRequest.current) setSwitchingDocId(null);
      }
    },
    [doc?.id, token, rootDocId, rememberDisplayedHistory, restoreDisplayedHistory],
  );

  // 响应浏览器前进/后退切换 ?doc= 章节
  useEffect(() => {
    if (!hasDirectoryTree) return;
    const rememberVisibleEntry = () => {
      if (doc?.id && (parseShareChapterId(window.location.search) || rootDocId) === doc.id) {
        rememberDisplayedHistory(doc.id);
      }
    };
    rememberVisibleEntry();
    const handlePopState = () => {
      const targetId = parseShareChapterId(window.location.search) || rootDocId;
      if (targetId) {
        void selectChapter(targetId, { skipPushState: true });
      }
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', rememberVisibleEntry);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', rememberVisibleEntry);
    };
  }, [hasDirectoryTree, rootDocId, doc?.id, rememberDisplayedHistory, selectChapter]);

  useEffect(() => () => { activeRequest.current += 1; }, []);

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (verifying || !password.trim()) return;
    const run = ++activeRequest.current;
    setVerifying(true);
    setError('');
    try {
      const rootDocument = await openShare(token, password.trim());
      if (run !== activeRequest.current) return;
      setPassword('');
      if (metadata) {
        await hydrateDirectorySession(metadata, rootDocument, () => run !== activeRequest.current);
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
    target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  };

  const canExport = Boolean(metadata?.allowExport);
  const canDiscuss = metadata?.permission === 'COMMENT';
  const protectCopy = Boolean(metadata?.disableCopy || !canExport);
  const currentTitle = doc?.title || metadata?.title || '无标题文档';

  const tree = (mobile: boolean) => {
    if (!doc) return null;
    const id = mobile ? mobileTreeSearchId : treeSearchId;
    return (
      <>
        <div className="relative my-3">
          <label className="sr-only" htmlFor={id}>筛选站点章节</label>
          <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
          <Input id={id} type="search" autoCorrect="off" spellCheck={false} value={treeSearch} className="h-10 pl-9 lg:h-9"
            onChange={(event) => setTreeSearch(event.target.value)} placeholder="查找章节标题" />
        </div>
        <nav aria-label={mobile ? '移动端章节目录' : '帮助中心章节目录'}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
          {filteredTreeBranches.length ? (
            <ShareTreeList branches={filteredTreeBranches} activeDocId={doc.id}
              expandedIds={expandedIds} forceExpandAll={Boolean(treeSearch.trim())}
              onToggleExpand={toggleTreeExpand} onSelectNode={(id) => void selectChapter(id)}
              regionPrefix={mobile ? 'mobile-tree' : 'desktop-tree'} />
          ) : (
            <div className="py-5 text-center text-[13px] text-ink-muted">
              <p>没有匹配的章节。</p>
              <Button variant="ghost" onClick={() => setTreeSearch('')}>清除筛选</Button>
            </div>
          )}
        </nav>
      </>
    );
  };

  const outline = (
    <nav aria-label="本页标题目录" className="nt-reader-outline">
      {headings.map((heading) => (
        <a key={heading.id} href={'#' + heading.id} aria-current={activeHeadingId === heading.id ? 'location' : undefined}
          onClick={(e) => handleOutlineJump(e, heading.id)} style={{ paddingLeft: 10 + (heading.level - 1) * 12 }}>
          <span className="line-clamp-2">{heading.text}</span>
        </a>
      ))}
    </nav>
  );

  return (
    <div className="nt-public min-h-dvh bg-canvas text-ink">
      <a className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-1 focus:z-50 focus:bg-surface focus:p-3 print:hidden"
        href={doc ? '#share-document' : '#share-access'}>跳到主要内容</a>
      <header aria-label="公开知识库导航" className="sticky top-0 z-30 border-b border-line bg-canvas print:hidden">
        <div className="mx-auto flex min-h-[52px] max-w-[1420px] items-center gap-2 px-3 sm:px-6">
          {hasDirectoryTree && doc && (
            <Button ref={menuTrigger} variant="ghost" size="icon" aria-label="打开章节目录" className="h-11 w-10 shrink-0 lg:hidden"
              aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(true)}>
              <Menu size={18} aria-hidden="true" />
            </Button>
          )}
          <div className="flex min-w-0 flex-1 items-center gap-2.5 text-[13px]">
            <BrandMark className="h-7 w-7" />
            <span className="hidden text-base font-semibold tracking-tight sm:inline">Noter</span>
            <span className="hidden h-4 border-l border-line-strong sm:block" />
            <span className="truncate font-medium text-ink-muted" title={metadata?.title}>
              {metadata?.title || (effectiveIncludeChildren ? '共享目录' : '共享文档')}
            </span>
          </div>
          {doc && canDiscuss && (
            <a href="#share-discussion" className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-accent hover:bg-accent-soft sm:h-8">
              <MessageSquare size={15} aria-hidden="true" />讨论
            </a>
          )}
          {doc && canExport && <ShareExport key={doc.id} token={token} docId={doc.id} title={doc.title} />}
        </div>
        {doc && <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px]">
          <div className="h-full bg-accent transition-[width] duration-150" style={{ width: readingProgress + '%' }} />
        </div>}
      </header>

      {chapterSwitchBlocked && (
        <p role="status" className="sticky top-[53px] z-20 border-b border-line bg-canvas px-4 py-2.5 text-center text-[13px] text-ink print:hidden">
          本章讨论有操作正在提交，请等提交完成后再切换章节。
        </p>
      )}

      {error && (
        <div role="alert" className="mx-auto flex max-w-3xl items-center justify-between gap-3 border-b border-line px-5 py-3 text-[13px] text-status-danger print:hidden">
          <span>{error}</span>
          {!doc && !initialLoading && !metadata?.hasPassword && (
            <Button variant="outline" onClick={() => setLoadRetry((n) => n + 1)}>
              <RefreshCw size={14} aria-hidden="true" />重试
            </Button>
          )}
          {doc && <Button variant="ghost" onClick={() => setError('')}>关闭</Button>}
        </div>
      )}

      {!doc && (
        <main id="share-access" tabIndex={-1} className="mx-auto max-w-[458px] px-6 pb-12 pt-[clamp(3rem,15vh,10rem)] outline-none print:hidden">
          {initialLoading ? (
            <p role="status" className="text-sm text-ink-muted">正在打开分享内容…</p>
          ) : metadata?.hasPassword ? (
            <>
              <div className="mb-3 flex items-center gap-2 border-l-2 border-accent pl-3 text-[13px] font-medium text-accent">
                <Lock size={15} aria-hidden="true" />{effectiveIncludeChildren ? '受保护的共享目录' : '受保护的共享文档'}
              </div>
              <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{currentTitle}</h1>
              <p className="mt-3 text-sm leading-relaxed text-ink-muted">请输入分享人提供的密码。无需注册 Noter 账号。</p>
              <form onSubmit={verify} className="mt-7 space-y-3">
                <label htmlFor="public-share-password" className="block text-[13px] font-medium">访问密码</label>
                <Input aria-label="分享密码" id="public-share-password" name="public-share-password" type="password"
                  autoComplete="current-password" maxLength={128} required disabled={verifying} className="h-11 text-base sm:text-sm"
                  value={password} onChange={(event) => setPassword(event.target.value)} />
                <Button type="submit" disabled={verifying || !password.trim()} className="h-11 w-full">
                  {verifying ? '正在验证…' : '验证并进入'}<ArrowRight size={16} aria-hidden="true" />
                </Button>
              </form>
            </>
          ) : (
            <>
              <h1 className="text-xl font-semibold">暂时无法打开分享</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">如果重试后仍未恢复，请向分享人确认链接和有效期。</p>
            </>
          )}
        </main>
      )}

      {doc && (
        <div className="nt-reader-layout" data-directory={hasDirectoryTree} data-outline={headings.length > 0}>
          {hasDirectoryTree && (
            <aside aria-label="帮助中心目录栏" className="nt-reader-navigation print:hidden">
              <header className="flex items-center gap-2 pl-1 text-[13px] font-semibold">
                <FolderTree size={16} className="text-accent" aria-hidden="true" />
                站点章节目录
                <span className="ml-auto text-xs font-normal tabular-nums text-ink-muted">{flatChapters.length} 篇</span>
              </header>
              {tree(false)}
            </aside>
          )}

          <main id="share-document" className="noter-share-print min-w-0" tabIndex={-1}>
            <div className="nt-reader-page">
              {hasDirectoryTree && chapterContext.trail.length > 1 && (
                <nav aria-label="章节路径" className="mb-4 flex flex-wrap items-center gap-y-1 text-xs text-ink-muted print:hidden">
                  {chapterContext.trail.slice(0, -1).map((item) => (
                    <span key={item.id} className="inline-flex max-w-full items-center gap-1">
                      <button type="button" className="truncate rounded px-1 py-1 hover:bg-hover hover:text-ink"
                        title={item.title} onClick={() => void selectChapter(item.id)}>{item.title || '无标题章节'}</button>
                      <ChevronRight size={13} aria-hidden="true" className="shrink-0" />
                    </span>
                  ))}
                  <span aria-current="page" className="pl-1">第 {chapterContext.currentIndex + 1} 章</span>
                </nav>
              )}
              <h1 tabIndex={-1} ref={titleRef}
                className="flex items-start gap-2.5 text-[24px] font-semibold leading-snug tracking-tight outline-none sm:text-[28px]">
                {doc.icon && <span className="mt-1 shrink-0 text-ink-muted print:hidden"><DocEmblemIcon icon={doc.icon} size={23} /></span>}
                <span className="min-w-0 [overflow-wrap:anywhere]">{currentTitle}</span>
              </h1>
              <div className="mb-5 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line pb-4 text-xs text-ink-muted print:hidden">
                {doc.isLocked && <span className="inline-flex items-center gap-1 font-medium"><Lock size={13} aria-hidden="true" />已定稿只读</span>}
                <span>{canDiscuss ? '可评论' : '仅阅读'}{!canExport ? ' · 禁止导出' : ''}{protectCopy ? ' · 限制复制' : ''}</span>
                {doc.updatedAt && <span className="inline-flex items-center gap-1"><Clock size={13} aria-hidden="true" />更新于 {formatDocUpdatedTime(doc.updatedAt)}</span>}
                <span className="inline-flex items-center gap-1"><BookOpen size={13} aria-hidden="true" />
                  {readingMetrics.wordCount} 字 · 约 {readingMetrics.readingMinutes} 分钟
                </span>
                {hasDirectoryTree && chapterContext.currentIndex >= 0 && (
                  <span className="tabular-nums">{chapterContext.currentIndex + 1} / {flatChapters.length} 章</span>
                )}
              </div>
              {Boolean(headings.length) && (
                <div className="mb-5 border-b border-line pb-2 xl:hidden print:hidden">
                  <button type="button" className="flex min-h-10 w-full items-center gap-2 text-[13px] font-medium"
                    aria-expanded={mobileOutlineOpen} aria-controls={mobileOutlineRegionId}
                    onClick={() => setMobileOutlineOpen((previous) => !previous)}>
                    <ListTree size={16} className="text-accent" aria-hidden="true" />本页目录 ({headings.length})
                    <ChevronDown size={16} aria-hidden="true" className={mobileOutlineOpen ? 'ml-auto rotate-180' : 'ml-auto'} />
                  </button>
                  <div id={mobileOutlineRegionId} hidden={!mobileOutlineOpen}>{outline}</div>
                </div>
              )}
              {switchingDocId && <p className="mb-3 text-[13px] text-accent" role="status">正在加载章节正文…</p>}
              <article key={'body:' + doc.id} ref={articleRef} data-share-print-allowed={canExport} aria-busy={Boolean(switchingDocId)}
                className={protectCopy ? 'select-none' : undefined}
                onCopy={protectCopy ? (event) => event.preventDefault() : undefined}
                onContextMenu={protectCopy ? (event) => event.preventDefault() : undefined}>
                {doc.contentAst?.content?.length ? <ReadOnlyDocument ast={doc.contentAst} /> : (
                  <div className="whitespace-pre-wrap"><FormulaText text={doc.contentMd || '此文档暂无正文。'} /></div>
                )}
              </article>
              {canExport && <ShareAttachments key={'attachments:' + doc.id} token={token} docId={doc.id} />}
              {hasDirectoryTree && (chapterContext.prev || chapterContext.next) && (
                <nav aria-label="章节翻页" className="mt-8 flex flex-wrap justify-between gap-4 border-t border-line pt-4 print:hidden">
                  {chapterContext.prev && (
                    <button type="button" className="nt-reader-step text-left" disabled={Boolean(switchingDocId)}
                      onClick={() => void selectChapter(chapterContext.prev!.id)}>
                      <span className="inline-flex items-center gap-1 text-xs text-ink-muted"><ArrowLeft size={14} aria-hidden="true" />上一章</span>
                      <span className="block truncate font-medium">{chapterContext.prev.title || '无标题章节'}</span>
                    </button>
                  )}
                  {chapterContext.next && (
                    <button type="button" className="nt-reader-step ml-auto text-right" disabled={Boolean(switchingDocId)}
                      onClick={() => void selectChapter(chapterContext.next!.id)}>
                      <span className="inline-flex items-center gap-1 text-xs text-ink-muted">下一章<ArrowRight size={14} aria-hidden="true" /></span>
                      <span className="block truncate font-medium">{chapterContext.next.title || '无标题章节'}</span>
                    </button>
                  )}
                </nav>
              )}
              {canDiscuss && <ShareDiscussion token={token} docId={doc.id} switching={Boolean(switchingDocId)}
                guestName={guestName} onGuestNameChange={setGuestName}
                onDraftChange={onDraftChange} onWritePendingChange={onWritePendingChange} />}
            </div>
          </main>

          {Boolean(headings.length) && (
            <aside aria-label="本页大纲" className="nt-reader-margins print:hidden">
              <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold">
                <ListTree size={15} aria-hidden="true" className="text-accent" />
                本页目录 <span className="ml-auto text-xs font-normal tabular-nums text-ink-muted">{readingProgress}%</span>
              </div>
              {outline}
            </aside>
          )}
        </div>
      )}

      {hasDirectoryTree && doc && (
        <Dialog open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <DialogContent aria-describedby={undefined}
            className="left-0 top-0 flex h-dvh w-[min(23rem,88dvw)] max-w-none translate-x-0 translate-y-0 flex-col rounded-none p-4"
            onCloseAutoFocus={(e) => { e.preventDefault(); menuTrigger.current?.focus(); }}>
            <div className="flex items-center justify-between gap-2">
              <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
                <FolderTree size={16} aria-hidden="true" className="text-accent" />站点章节目录
              </DialogTitle>
              <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="关闭章节目录" onClick={() => setMobileNavOpen(false)}>
                <X size={17} aria-hidden="true" />
              </Button>
            </div>
            {tree(true)}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
