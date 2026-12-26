import { FormEvent, MouseEvent as ReactMouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
} from '../../services/publicShare';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import {
  bindShareHeadingAnchors,
  buildPublicShareTree,
  buildShareChapterSearch,
  estimateReadingMetrics,
  extractAstHeadings,
  filterShareTreeBranches,
  findShareChapterContext,
  flattenShareTreeOrder,
  parseShareChapterId,
} from './shareReaderHelpers';

// Use the true history entry's key when available. Fragment links can occupy
// additional entries, so counting only chapter pushes cannot restore the cursor.
type ReaderNavigation = {
  currentEntry: { key: string } | null;
  entries: () => Array<{ key: string; sameDocument: boolean }>;
  traverseTo: (key: string) => { committed: Promise<unknown>; finished: Promise<unknown> };
};

export interface ShareHistoryWindowLike {
  location: {
    href: string;
    pathname: string;
    search: string;
  };
  history: {
    pushState: (data: unknown, unused: string, url?: string | URL | null) => void;
    replaceState: (data: unknown, unused: string, url?: string | URL | null) => void;
  };
  addEventListener: (type: 'popstate' | 'hashchange', listener: () => void) => void;
  removeEventListener: (type: 'popstate' | 'hashchange', listener: () => void) => void;
  navigation?: ReaderNavigation;
}

const getReaderNavigation = (win?: ShareHistoryWindowLike) =>
  (win as (ShareHistoryWindowLike & { navigation?: ReaderNavigation }) | undefined)?.navigation;

export interface ShareChapterSwitchRuntime {
  activeRequestRef: { current: number };
  currentDocIdRef: { current: string | null };
  rootDocIdRef: { current: string | null };
  switchingDocIdRef: { current: string | null };
  docRef: { current: DocumentDetailResponse | null };
  hasUnsentDraftRef: { current: boolean };
  discussionWritePendingRef: { current: boolean };
  closeMobilePanels: () => void;
  setSwitchingDocId: (docId: string | null) => void;
  setChapterSwitchBlocked: (blocked: boolean) => void;
  setError: (message: string) => void;
  applyDoc: (nextDoc: DocumentDetailResponse) => void;
  fetchDocument: (docId: string) => Promise<DocumentDetailResponse>;
  rememberDisplayedHistory: (docId: string) => void;
  restoreDisplayedHistory: (docId: string, rootId: string | null, run: number) => void;
  confirmDiscardDraft: () => boolean;
  onAfterChapterApplied: () => void;
  win?: ShareHistoryWindowLike;
}

/**
 * 执行章节切换（含目录点击与浏览器 popstate 回退/前进）。
 * 使用 ref 保存当前文档、在途切换和请求代际，确保高速切换与立即后退时不会丢失 popstate 或被过期响应覆盖。
 */
export async function performShareChapterSwitch(
  runtime: ShareChapterSwitchRuntime,
  targetDocId: string,
  options?: { skipPushState?: boolean },
): Promise<void> {
  const win = runtime.win ?? (typeof window !== 'undefined' ? (window as unknown as ShareHistoryWindowLike) : undefined);
  runtime.closeMobilePanels();

  const currentDocId = runtime.currentDocIdRef.current;
  const inFlightDocId = runtime.switchingDocIdRef.current;

  // 仅当目标就是当前已展示章节且无在途切换时才短路
  if (!targetDocId || (targetDocId === currentDocId && !inFlightDocId)) {
    if (targetDocId && options?.skipPushState) {
      runtime.rememberDisplayedHistory(targetDocId);
    }
    runtime.setSwitchingDocId(null);
    return;
  }

  // 避免重复点击同一个仍在加载中的目标章节触发冗余请求
  if (targetDocId === inFlightDocId && !options?.skipPushState) {
    return;
  }

  // 后触发的点击或历史回退必须覆盖旧请求
  const requestId = ++runtime.activeRequestRef.current;

  // A -> B 切换尚在途时若用户触发 popstate 退回当前已渲染的 A，立即取消 B 并保留 A
  if (targetDocId === currentDocId && inFlightDocId) {
    runtime.setSwitchingDocId(null);
    runtime.setError('');
    if (!options?.skipPushState && win) {
      const search = buildShareChapterSearch(win.location.search, targetDocId, runtime.rootDocIdRef.current);
      if (win.location.search !== search) {
        win.history.pushState({ docId: targetDocId }, '', win.location.pathname + search);
      }
    }
    runtime.rememberDisplayedHistory(targetDocId);
    return;
  }

  const pending = runtime.discussionWritePendingRef.current;
  if (pending || (runtime.hasUnsentDraftRef.current && !runtime.confirmDiscardDraft())) {
    if (pending) runtime.setChapterSwitchBlocked(true);
    if (options?.skipPushState && runtime.docRef.current) {
      runtime.restoreDisplayedHistory(runtime.docRef.current.id, runtime.rootDocIdRef.current, requestId);
    }
    runtime.setSwitchingDocId(null);
    return;
  }

  runtime.setSwitchingDocId(targetDocId);
  runtime.setError('');
  try {
    const nextDoc = await runtime.fetchDocument(targetDocId);
    if (requestId !== runtime.activeRequestRef.current) return;
    runtime.applyDoc(nextDoc);
    if (!options?.skipPushState && win) {
      const search = buildShareChapterSearch(win.location.search, targetDocId, runtime.rootDocIdRef.current);
      win.history.pushState({ docId: targetDocId }, '', win.location.pathname + search);
    }
    runtime.rememberDisplayedHistory(nextDoc.id);
    runtime.onAfterChapterApplied();
  } catch (err) {
    if (requestId !== runtime.activeRequestRef.current) return;
    if (options?.skipPushState && runtime.docRef.current) {
      runtime.restoreDisplayedHistory(runtime.docRef.current.id, runtime.rootDocIdRef.current, requestId);
    }
    runtime.setError(formatApiErrorMessage(err, '切换章节失败或该文档不可访问'));
  } finally {
    if (requestId === runtime.activeRequestRef.current) {
      runtime.setSwitchingDocId(null);
    }
  }
}

export interface ShareHistoryListenerDeps {
  currentDocIdRef: { current: string | null };
  rootDocIdRef: { current: string | null };
  selectChapterRef: { current: (targetDocId: string, options?: { skipPushState?: boolean }) => Promise<void> };
  rememberDisplayedHistory: (docId: string) => void;
}

/**
 * 仅在目录树可用状态变化时注册一次 popstate / hashchange 监听，
 * 避免随当前章节变化反复拆装监听器而漏接快速回退事件。
 */
export function attachShareHistoryListeners(
  win: ShareHistoryWindowLike,
  deps: ShareHistoryListenerDeps,
): () => void {
  const rememberVisibleEntry = () => {
    const activeDocId = deps.currentDocIdRef.current;
    const activeRootId = deps.rootDocIdRef.current;
    if (activeDocId && (parseShareChapterId(win.location.search) || activeRootId) === activeDocId) {
      deps.rememberDisplayedHistory(activeDocId);
    }
  };
  rememberVisibleEntry();

  const handlePopState = () => {
    const targetId = parseShareChapterId(win.location.search) || deps.rootDocIdRef.current;
    if (targetId) {
      void deps.selectChapterRef.current(targetId, { skipPushState: true });
    }
  };

  win.addEventListener('popstate', handlePopState);
  win.addEventListener('hashchange', rememberVisibleEntry);
  return () => {
    win.removeEventListener('popstate', handlePopState);
    win.removeEventListener('hashchange', rememberVisibleEntry);
  };
}

export function usePublicShareSession(token: string) {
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

  const activeRequestRef = useRef(0);
  const currentDocIdRef = useRef<string | null>(null);
  const rootDocIdRef = useRef<string | null>(null);
  const switchingDocIdRef = useRef<string | null>(null);
  const docRef = useRef<DocumentDetailResponse | null>(null);
  const selectChapterRef = useRef<(targetDocId: string, options?: { skipPushState?: boolean }) => Promise<void>>(
    async () => {},
  );
  const displayedHistory = useRef<{ docId: string; key: string } | null>(null);
  const hasUnsentDraft = useRef(false);
  const discussionWritePending = useRef(false);

  const menuTrigger = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const articleRef = useRef<HTMLElement | null>(null);

  const updateDoc = useCallback((nextDoc: DocumentDetailResponse | null) => {
    docRef.current = nextDoc;
    currentDocIdRef.current = nextDoc?.id ?? null;
    setDoc(nextDoc);
  }, []);

  const updateRootDocId = useCallback((nextRootId: string | null) => {
    rootDocIdRef.current = nextRootId;
    setRootDocId(nextRootId);
  }, []);

  const updateSwitchingDocId = useCallback((nextSwitchingId: string | null) => {
    switchingDocIdRef.current = nextSwitchingId;
    setSwitchingDocId(nextSwitchingId);
  }, []);

  const onDraftChange = useCallback((dirty: boolean) => {
    hasUnsentDraft.current = dirty;
  }, []);

  const onWritePendingChange = useCallback((pending: boolean) => {
    discussionWritePending.current = pending;
    if (!pending) setChapterSwitchBlocked(false);
  }, []);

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

  // 刷新 AST 中内嵌图片的临时访问地址
  useEffect(() => {
    if (!doc) return;
    let active = true;
    if (hasImageInAst(doc.contentAst)) {
      void refreshShareImages(token, doc.contentAst)
        .then((ast) => {
          if (!active) return;
          setDoc((current) => {
            if (!current || current.id !== doc.id) return current;
            const updated = { ...current, contentAst: ast };
            docRef.current = updated;
            return updated;
          });
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [doc?.id, token]);

  // 为渲染后的 H1~H6 标题分配确定性锚点 ID 与 tabindex="-1"，配合 IntersectionObserver 驱动 Scrollspy
  useEffect(() => {
    const articleEl = articleRef.current;
    if (!articleEl || !doc || headings.length === 0) {
      setActiveHeadingId('');
      return;
    }

    let disposed = false;
    let observer: IntersectionObserver | null = null;
    let mutationObserver: MutationObserver | null = null;
    let rafId: number | null = null;
    let observedHeadings: HTMLElement[] = [];

    setActiveHeadingId(headings[0]?.id || '');

    const syncHeadings = () => {
      if (disposed) return;
      const domHeadings = bindShareHeadingAnchors(articleEl, headings);
      if (domHeadings.length === 0) return;

      const sameTargets =
        domHeadings.length === observedHeadings.length &&
        domHeadings.every((el, index) => el === observedHeadings[index]);
      if (sameTargets) return;

      observer?.disconnect();
      observedHeadings = domHeadings;

      if (typeof IntersectionObserver === 'function') {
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
    };

    syncHeadings();
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        syncHeadings();
      });
    }
    if (typeof MutationObserver === 'function') {
      mutationObserver = new MutationObserver(() => {
        syncHeadings();
      });
      mutationObserver.observe(articleEl, { childList: true, subtree: true });
    }

    return () => {
      disposed = true;
      if (rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
      mutationObserver?.disconnect();
      observer?.disconnect();
    };
  }, [doc?.id, doc?.contentAst, headings]);

  // 跟踪正文阅读进度条（只计算文章容器，不受后续讨论区长度影响）
  useEffect(() => {
    if (!doc || typeof window === 'undefined' || typeof document === 'undefined') return;
    document.title = (doc.title || '分享文档') + ' · Noter';
    const updateProgress = () => {
      const bounds = articleRef.current?.getBoundingClientRect();
      if (!bounds) return;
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

  const rememberDisplayedHistory = useCallback((docId: string) => {
    if (typeof window === 'undefined') return;
    const key = getReaderNavigation(window as unknown as ShareHistoryWindowLike)?.currentEntry?.key;
    if (key) displayedHistory.current = { docId, key };
  }, []);

  const restoreDisplayedHistory = useCallback((docId: string, currentRootId: string | null, run: number) => {
    if (typeof window === 'undefined') return;
    const attemptedUrl = window.location.href;
    const restoreUrl = () => {
      if (activeRequestRef.current !== run || attemptedUrl !== window.location.href) return;
      const search = buildShareChapterSearch(window.location.search, docId, currentRootId);
      window.history.replaceState({ docId }, '', window.location.pathname + search);
    };
    const navigation = getReaderNavigation(window as unknown as ShareHistoryWindowLike);
    const entry = displayedHistory.current;
    if (
      entry?.docId === docId &&
      navigation?.currentEntry?.key !== entry.key &&
      navigation?.entries().some((candidate) => candidate.key === entry.key && candidate.sameDocument)
    ) {
      try {
        const result = navigation.traverseTo(entry.key);
        // 已被后续操作取代的历史回拨不得覆盖用户最新的导航
        void result.committed.catch(restoreUrl);
        void result.finished.catch(() => {});
        return;
      } catch {
        // 部分内置浏览器暴露了 navigation 对象但不允许调用 traverseTo
      }
    }
    restoreUrl();
  }, []);

  const hydrateDirectorySession = useCallback(
    async (
      meta: PublicShareMetadata,
      verifiedRootDoc: DocumentDetailResponse,
      isCancelled: () => boolean,
    ) => {
      const resolvedRootId = meta.rootDocId || getShareAuthMeta(token)?.rootDocId || verifiedRootDoc.id;
      updateRootDocId(resolvedRootId);
      const isTreeMode = Boolean(meta.includeChildren ?? getShareAuthMeta(token)?.includeChildren);
      if (!isTreeMode) {
        setTreeNodes([]);
        updateDoc(verifiedRootDoc);
        return;
      }

      const nodes = await getShareTree(token).catch(() => {
        if (!isCancelled()) setError('章节目录读取失败，当前只显示分享首页。');
        return [] as PublicShareTreeNodeDto[];
      });
      if (isCancelled()) return;
      setTreeNodes(nodes);

      const requestedChapterId =
        typeof window !== 'undefined' ? parseShareChapterId(window.location.search) : null;
      const hasRequestedNode = Boolean(
        requestedChapterId && nodes.some((node) => node.id === requestedChapterId),
      );
      if (requestedChapterId && hasRequestedNode && requestedChapterId !== verifiedRootDoc.id) {
        try {
          const targetDoc = await openShareDocument(token, requestedChapterId);
          if (!isCancelled()) {
            updateDoc(targetDoc);
            rememberDisplayedHistory(targetDoc.id);
            return;
          }
        } catch {
          // 目标章节无权或已不可访问时回落根目录主页
        }
      }
      if (!isCancelled()) {
        if (requestedChapterId && requestedChapterId !== resolvedRootId && nodes.length && typeof window !== 'undefined') {
          setError('此章节无法打开，已为你显示分享首页。');
          window.history.replaceState(
            { docId: resolvedRootId },
            '',
            window.location.pathname + buildShareChapterSearch(window.location.search, resolvedRootId, resolvedRootId),
          );
        }
        updateDoc(verifiedRootDoc);
        rememberDisplayedHistory(verifiedRootDoc.id);
      }
    },
    [token, updateDoc, updateRootDocId, rememberDisplayedHistory],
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
      await performShareChapterSwitch(
        {
          activeRequestRef,
          currentDocIdRef,
          rootDocIdRef,
          switchingDocIdRef,
          docRef,
          hasUnsentDraftRef: hasUnsentDraft,
          discussionWritePendingRef: discussionWritePending,
          closeMobilePanels: () => {
            setMobileNavOpen(false);
            setMobileOutlineOpen(false);
          },
          setSwitchingDocId: updateSwitchingDocId,
          setChapterSwitchBlocked,
          setError,
          applyDoc: updateDoc,
          fetchDocument: (docId) => openShareDocument(token, docId),
          rememberDisplayedHistory,
          restoreDisplayedHistory,
          confirmDiscardDraft: () =>
            typeof window === 'undefined' ||
            window.confirm('还有未发送的评论或回复。切换章节会丢弃草稿，仍要切换吗？'),
          onAfterChapterApplied: () => {
            if (typeof window === 'undefined') return;
            window.scrollTo({ top: 0, behavior: 'instant' });
            window.requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }));
          },
        },
        targetDocId,
        options,
      );
    },
    [token, updateDoc, updateSwitchingDocId, rememberDisplayedHistory, restoreDisplayedHistory],
  );

  selectChapterRef.current = selectChapter;

  // 仅按 [hasDirectoryTree] 注册一次 popstate / hashchange 监听
  useEffect(() => {
    if (!hasDirectoryTree || typeof window === 'undefined') return;
    return attachShareHistoryListeners(window as unknown as ShareHistoryWindowLike, {
      currentDocIdRef,
      rootDocIdRef,
      selectChapterRef,
      rememberDisplayedHistory,
    });
  }, [hasDirectoryTree, rememberDisplayedHistory]);

  // 同步当前展示文档的历史条目 key（不重新注册 popstate 监听）
  useEffect(() => {
    if (!hasDirectoryTree || !doc?.id || typeof window === 'undefined') return;
    if ((parseShareChapterId(window.location.search) || rootDocIdRef.current) === doc.id) {
      rememberDisplayedHistory(doc.id);
    }
  }, [hasDirectoryTree, doc?.id, rememberDisplayedHistory]);

  useEffect(() => () => {
    activeRequestRef.current += 1;
  }, []);

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (verifying || !password.trim()) return;
    const run = ++activeRequestRef.current;
    setVerifying(true);
    setError('');
    try {
      const rootDocument = await openShare(token, password.trim());
      if (run !== activeRequestRef.current) return;
      setPassword('');
      if (metadata) {
        await hydrateDirectorySession(metadata, rootDocument, () => run !== activeRequestRef.current);
      } else {
        updateDoc(rootDocument);
      }
    } catch (err) {
      setError(formatApiErrorMessage(err, '验证失败'));
    } finally {
      setVerifying(false);
    }
  };

  const toggleTreeExpand = useCallback((nodeId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }, []);

  const handleOutlineJump = useCallback((event: ReactMouseEvent<HTMLAnchorElement>, headingId: string) => {
    event.preventDefault();
    const target = document.getElementById(headingId);
    if (!target) return;
    setActiveHeadingId(headingId);
    setMobileOutlineOpen(false);
    target.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
    target.focus({ preventScroll: true });
  }, []);

  const retryLoad = useCallback(() => {
    setLoadRetry((n) => n + 1);
  }, []);

  const clearError = useCallback(() => {
    setError('');
  }, []);

  const canExport = Boolean(metadata?.allowExport);
  const canDiscuss = metadata?.permission === 'COMMENT';
  const protectCopy = Boolean(metadata?.disableCopy || !canExport);
  const currentTitle = doc?.title || metadata?.title || '无标题文档';

  return {
    metadata,
    rootDocId,
    doc,
    treeSearch,
    setTreeSearch,
    expandedIds,
    switchingDocId,
    chapterSwitchBlocked,
    mobileNavOpen,
    setMobileNavOpen,
    mobileOutlineOpen,
    setMobileOutlineOpen,
    password,
    setPassword,
    error,
    clearError,
    initialLoading,
    verifying,
    retryLoad,
    guestName,
    setGuestName,
    activeHeadingId,
    readingProgress,
    menuTrigger,
    titleRef,
    articleRef,
    effectiveIncludeChildren,
    filteredTreeBranches,
    flatChapters,
    hasDirectoryTree,
    chapterContext,
    headings,
    readingMetrics,
    canExport,
    canDiscuss,
    protectCopy,
    currentTitle,
    verify,
    selectChapter,
    toggleTreeExpand,
    handleOutlineJump,
    onDraftChange,
    onWritePendingChange,
  };
}
