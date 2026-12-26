import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorkspaceSummary } from '@syncnote/shared';
import type { CollabUser } from '../components/Editor/CollabEditor';
import type { TagFilterMode } from '../components/Tree/DirectoryTree';
import { locateDocumentSearchMatch } from '../components/Layout/documentSearchMatch';
import type { SearchResultIntent } from '../components/Modals/searchSession';
import { apiClient } from '../services/apiClient';
import { kbStore, type ExtendedDocNode, type TagItem } from '../services/knowledgeBaseStore';
import {
  runWorkspaceAddressNavigation,
  type WorkspaceDeepLinkIntent,
} from '../services/navigation/urlSync';
import { buildWorkspacePath, writeWorkspacePath } from '../services/workspaceNavigation';

export type NavigationStatus = 'loading' | 'ready' | 'unavailable' | 'retryable';

export interface WorkspaceStoreSnapshotTarget {
  getPrevWorkspaceId: () => string | null;
  setPrevWorkspaceId: (id: string | null) => void;
  setTreeData: (nodes: ExtendedDocNode[]) => void;
  setFavorites: (nodes: ExtendedDocNode[]) => void;
  setTags: (tags: TagItem[]) => void;
  setTrashCount: (count: number) => void;
  setStoreError: (err: string | null) => void;
  setSelectedTagFilter: (tagId: string) => void;
  setActiveWorkspace: (ws: WorkspaceSummary | null) => void;
  setAllWorkspaces: (list: WorkspaceSummary[]) => void;
}

export function applyKbStoreTreeSnapshot(
  store: Pick<
    typeof kbStore,
    'hasLoadedActiveWorkspaceTree' | 'getTree' | 'getFavorites' | 'getTags' | 'getTrash' | 'getLastError'
  >,
  target: Pick<
    WorkspaceStoreSnapshotTarget,
    'setTreeData' | 'setFavorites' | 'setTags' | 'setTrashCount' | 'setStoreError'
  >,
): void {
  const ready = store.hasLoadedActiveWorkspaceTree();
  target.setTreeData(ready ? [...store.getTree()] : []);
  target.setFavorites(ready ? store.getFavorites() : []);
  target.setTags(ready ? [...store.getTags()] : []);
  target.setTrashCount(ready ? store.getTrash().length : 0);
  target.setStoreError(store.getLastError());
}

export function applyKbStoreWorkspaceSync(
  store: Pick<
    typeof kbStore,
    | 'hasLoadedActiveWorkspaceTree'
    | 'getTree'
    | 'getFavorites'
    | 'getTags'
    | 'getTrash'
    | 'getLastError'
    | 'hasLoadedWorkspaceList'
    | 'getActiveWorkspace'
    | 'getWorkspaces'
  >,
  target: WorkspaceStoreSnapshotTarget,
): void {
  applyKbStoreTreeSnapshot(store, target);
  if (store.hasLoadedWorkspaceList()) {
    const nextActive = store.getActiveWorkspace();
    const nextWsId = nextActive?.id ?? null;
    const prevWsId = target.getPrevWorkspaceId();
    if (prevWsId !== null && prevWsId !== nextWsId) {
      target.setSelectedTagFilter('');
    }
    target.setPrevWorkspaceId(nextWsId);
    target.setActiveWorkspace(nextActive);
    target.setAllWorkspaces([...store.getWorkspaces()]);
  }
}

export interface UseWorkspaceUrlSyncOptions {
  mainRef: React.RefObject<HTMLElement | null>;
  hasOverlay: boolean;
  hasActiveDrawer: boolean;
  onBeforeResolve: (info: { hasDocId: boolean }) => void;
  onConsumeModalIntent: (intent: WorkspaceDeepLinkIntent) => boolean;
  onAlreadyOnDoc: () => void;
  onNavigateFilesBeforePush: () => void;
  onClearOverlayTrigger: () => void;
  onCleanupDrawer: () => void;
  onUserLoaded?: (user: CollabUser) => void;
}

/**
 * 负责工作空间路由解析与地址栏同步、一次性 ?modal/?tab 深链消费、
 * kbStore 状态订阅（目录/收藏/标签/废纸篓/当前空间）、文档标题与搜索正文定位。
 */
export function useWorkspaceUrlSync(options: UseWorkspaceUrlSyncOptions) {
  const { mainRef, hasOverlay, hasActiveDrawer } = options;

  const [treeData, setTreeData] = useState<ExtendedDocNode[]>([]);
  const [favorites, setFavorites] = useState<ExtendedDocNode[]>([]);
  const [tags, setTags] = useState<TagItem[]>([]);
  const [trashCount, setTrashCount] = useState(0);
  const [storeError, setStoreError] = useState<string | null>(() => kbStore.getLastError());

  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceSummary | null>(() =>
    kbStore.hasLoadedWorkspaceList() ? kbStore.getActiveWorkspace() : null,
  );
  const [allWorkspaces, setAllWorkspaces] = useState<WorkspaceSummary[]>(() =>
    kbStore.hasLoadedWorkspaceList() ? [...kbStore.getWorkspaces()] : [],
  );

  const [selectedDocId, setSelectedDocId] = useState('');
  const [isFilesView, setIsFilesView] = useState(false);
  const [navigationStatus, setNavigationStatus] = useState<NavigationStatus>('loading');
  const [selectedTagFilters, setSelectedTagFiltersState] = useState<string[]>([]);
  const [tagFilterMode, setTagFilterMode] = useState<TagFilterMode>('all');
  const selectedTagFilter = selectedTagFilters[0] ?? '';

  const setSelectedTagFilters = useCallback((next: string[]) => {
    const unique = [...new Set(next.filter(Boolean))];
    setSelectedTagFiltersState(unique);
    if (unique.length === 0) setTagFilterMode('all');
  }, []);

  const setSelectedTagFilter = useCallback((tagId: string) => {
    if (!tagId) {
      setSelectedTagFiltersState([]);
      setTagFilterMode('all');
    } else {
      setSelectedTagFiltersState([tagId]);
    }
  }, []);
  const [autoEditDocId, setAutoEditDocId] = useState('');
  const [searchMatch, setSearchMatch] = useState<SearchResultIntent | null>(null);
  const [searchMatchStatus, setSearchMatchStatus] = useState<'locating' | 'located' | 'not-found'>('locating');

  const workspaceNavSeqRef = useRef(0);
  const lastRouteRef = useRef('');
  const focusAfterNavigationRef = useRef(false);
  const prevWorkspaceIdRef = useRef<string | null>(
    kbStore.hasLoadedWorkspaceList() ? (kbStore.getActiveWorkspace()?.id ?? null) : null,
  );

  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  const refreshTree = useCallback(() => {
    applyKbStoreTreeSnapshot(kbStore, {
      setTreeData,
      setFavorites,
      setTags,
      setTrashCount,
      setStoreError,
    });
  }, []);

  const syncFromStore = useCallback(() => {
    applyKbStoreWorkspaceSync(kbStore, {
      getPrevWorkspaceId: () => prevWorkspaceIdRef.current,
      setPrevWorkspaceId: (id) => {
        prevWorkspaceIdRef.current = id;
      },
      setTreeData,
      setFavorites,
      setTags,
      setTrashCount,
      setStoreError,
      setSelectedTagFilter,
      setActiveWorkspace,
      setAllWorkspaces,
    });
  }, []);

  const openWorkspaceAddress = useCallback(
    async (
      editNewDoc = false,
      retry = false,
      focusBody = false,
      intent?: SearchResultIntent,
    ) => {
      await runWorkspaceAddressNavigation(
        { editNewDoc, retry, focusBody, intent },
        {
          getLocation: () => ({
            pathname: window.location.pathname,
            search: window.location.search,
            hash: window.location.hash,
          }),
          writePath: (path, mode) => writeWorkspacePath(path, mode),
          nextRequestSeq: () => ++workspaceNavSeqRef.current,
          isRequestCurrent: (seq) => seq === workspaceNavSeqRef.current,
          hasLoadedWorkspaceList: () => kbStore.hasLoadedWorkspaceList(),
          // 深链优先加载成员列表后再按权限选定目标树，避免误载入默认空间
          initStore: () => kbStore.init({ loadActiveWorkspace: false }),
          getAuthorizedWorkspaceIds: () =>
            kbStore.hasLoadedWorkspaceList() ? kbStore.getWorkspaces().map(({ id }) => id) : null,
          getActiveWorkspace: () => kbStore.getActiveWorkspace(),
          isDemoMode: () => kbStore.getIsDemoMode(),
          lookupDocument: (id) => apiClient.getDocument(id),
          loadWorkspace: (id, seedIfEmpty, forceReload) =>
            kbStore.setActiveWorkspace(id, { seedIfEmpty, forceReload }),
          getVisibleDocumentWorkspaceId: (id) => kbStore.findDoc(id)?.workspaceId || null,
          getFirstVisibleDocumentId: () => kbStore.getTree()[0]?.id ?? null,
          onBeforeResolve: ({ fullRoute, hasDocId, focusBody: shouldFocus }) => {
            lastRouteRef.current = fullRoute;
            setSelectedDocId('');
            setAutoEditDocId('');
            setSearchMatch(null);
            focusAfterNavigationRef.current = shouldFocus;
            callbacksRef.current.onBeforeResolve({ hasDocId });
          },
          onStatusChange: (status) => setNavigationStatus(status),
          onConsumeModalIntent: (modalIntent) => callbacksRef.current.onConsumeModalIntent(modalIntent),
          onResolved: ({
            workspaceId,
            previousWorkspaceId,
            docId,
            isFilesView: nextIsFilesView,
            autoEditDocId: nextAutoEditDocId,
            searchMatch: nextSearchMatch,
            canonicalPath,
          }) => {
            if (previousWorkspaceId !== workspaceId) {
              setSelectedTagFilter('');
            }
            lastRouteRef.current = canonicalPath;
            setSelectedDocId(docId || '');
            setIsFilesView(nextIsFilesView);
            setAutoEditDocId(nextAutoEditDocId);
            if (nextSearchMatch) {
              setSearchMatchStatus('locating');
              setSearchMatch(nextSearchMatch);
            }
          },
        },
      );
    },
    [],
  );

  useEffect(() => {
    const unsubscribe = kbStore.subscribe(syncFromStore);
    const handlePopState = () => {
      const { pathname, search } = window.location;
      if (pathname + search !== lastRouteRef.current) {
        void openWorkspaceAddress(false, false, true);
      }
    };
    window.addEventListener('popstate', handlePopState);
    syncFromStore();
    void openWorkspaceAddress();

    const user = apiClient.getCurrentUser();
    if (user) {
      callbacksRef.current.onUserLoaded?.({
        id: user.id,
        name: user.username,
        color: '#B8422C',
        avatar: user.avatarUrl || '/avatars/slate.svg',
      });
    }

    return () => {
      workspaceNavSeqRef.current += 1;
      window.removeEventListener('popstate', handlePopState);
      callbacksRef.current.onCleanupDrawer();
      unsubscribe();
    };
  }, [openWorkspaceAddress, syncFromStore]);

  const selectedNode = kbStore.findDoc(selectedDocId);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (selectedDocId && selectedNode) {
      document.title = `${selectedNode.title || '无标题文稿'} · Noter`;
    } else if (isFilesView) {
      document.title = '共享资料库 · Noter';
    } else {
      document.title = '工作台概览 · Noter';
    }
  }, [selectedDocId, selectedNode?.title, isFilesView]);

  useEffect(() => {
    if (navigationStatus === 'loading' || hasOverlay || hasActiveDrawer || !focusAfterNavigationRef.current) {
      return;
    }
    focusAfterNavigationRef.current = false;
    callbacksRef.current.onClearOverlayTrigger();
    mainRef.current?.focus({ preventScroll: true });
  }, [navigationStatus, hasOverlay, hasActiveDrawer, mainRef]);

  useEffect(() => {
    if (!searchMatch || searchMatch.docId !== selectedDocId || navigationStatus !== 'ready' || !mainRef.current) {
      return;
    }
    setSearchMatchStatus('locating');
    return locateDocumentSearchMatch(mainRef.current, searchMatch, (located) => {
      setSearchMatchStatus(located ? 'located' : 'not-found');
    });
  }, [searchMatch, selectedDocId, navigationStatus, mainRef]);

  const navigateToWorkspace = useCallback(
    (
      workspaceId: string | null,
      docId?: string | null,
      editNewDoc = false,
      mode: 'push' | 'replace' = 'push',
      options?: { searchResult?: SearchResultIntent; discussion?: boolean; view?: 'files' },
    ) => {
      const query = options?.discussion
        ? 'modal=comments'
        : options?.view === 'files'
          ? 'view=files'
          : '';
      const path = buildWorkspacePath(workspaceId, docId, query);
      writeWorkspacePath(path, mode);
      void openWorkspaceAddress(editNewDoc, false, true, options?.searchResult);
    },
    [openWorkspaceAddress],
  );

  const navigateToDoc = useCallback(
    (id: string) => {
      if (
        navigationStatus === 'ready' &&
        id === selectedDocId &&
        !(!id && isFilesView) &&
        !new URLSearchParams(window.location.search).has('modal')
      ) {
        callbacksRef.current.onAlreadyOnDoc();
        return;
      }
      const workspaceId = kbStore.findDoc(id)?.workspaceId || kbStore.getActiveWorkspace()?.id || null;
      navigateToWorkspace(workspaceId, id);
    },
    [isFilesView, navigateToWorkspace, navigationStatus, selectedDocId],
  );

  const navigateToFiles = useCallback(() => {
    const workspaceId = kbStore.getActiveWorkspace()?.id || null;
    callbacksRef.current.onNavigateFilesBeforePush();
    navigateToWorkspace(workspaceId, null, false, 'push', { view: 'files' });
  }, [navigateToWorkspace]);

  const handleSelectWorkspace = useCallback(
    (workspaceId: string) => navigateToWorkspace(workspaceId),
    [navigateToWorkspace],
  );

  const handleSelectCrossWorkspaceDoc = useCallback(
    (workspaceId: string, docId: string) => navigateToWorkspace(workspaceId, docId),
    [navigateToWorkspace],
  );

  const handleOpenSearchResult = useCallback(
    (intent: SearchResultIntent) => {
      const wsId =
        intent.workspaceId ||
        kbStore.findDoc(intent.docId)?.workspaceId ||
        kbStore.getActiveWorkspace()?.id ||
        null;
      if (navigationStatus === 'ready' && selectedDocId === intent.docId && selectedNode?.workspaceId === wsId) {
        // 同一篇已打开文稿重复命中时直接重定位，不重载协同实例
        setSearchMatchStatus('locating');
        setSearchMatch({ ...intent });
        return;
      }
      navigateToWorkspace(wsId, intent.docId, false, 'push', { searchResult: intent });
    },
    [navigateToWorkspace, navigationStatus, selectedDocId, selectedNode?.workspaceId],
  );

  const handleOpenDocDiscussion = useCallback(
    (docId: string) => {
      const workspaceId = kbStore.findDoc(docId)?.workspaceId || kbStore.getActiveWorkspace()?.id || null;
      navigateToWorkspace(workspaceId, docId, false, 'push', { discussion: true });
    },
    [navigateToWorkspace],
  );

  const getNavSeq = useCallback(() => workspaceNavSeqRef.current, []);

  return {
    treeData,
    setTreeData,
    favorites,
    tags,
    trashCount,
    storeError,
    activeWorkspace,
    setActiveWorkspace,
    allWorkspaces,
    setAllWorkspaces,
    selectedDocId,
    selectedNode,
    isFilesView,
    navigationStatus,
    selectedTagFilter,
    selectedTagFilters,
    setSelectedTagFilter,
    setSelectedTagFilters,
    tagFilterMode,
    setTagFilterMode,
    autoEditDocId,
    searchMatch,
    setSearchMatch,
    searchMatchStatus,
    refreshTree,
    openWorkspaceAddress,
    navigateToWorkspace,
    navigateToDoc,
    navigateToFiles,
    handleSelectWorkspace,
    handleSelectCrossWorkspaceDoc,
    handleOpenSearchResult,
    handleOpenDocDiscussion,
    getNavSeq,
  };
}
