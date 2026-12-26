import type { WorkspaceSummary } from '@syncnote/shared';
import type { SearchResultIntent } from '../../components/Modals/searchSession';
import { parseSettingsTab, type SettingsTab } from '../../components/Settings/settingsTabs';
import type { RightDrawerTab } from '../../stores/drawerStore';
import {
  buildWorkspacePath,
  parseWorkspaceRoute,
  resolveWorkspaceRoute,
  type WorkspaceLoadResult,
} from '../workspaceNavigation';

export type WorkspaceOverlay =
  | { kind: 'search' | 'topology' | 'trash' | 'new-workspace' }
  | { kind: 'settings'; tab: SettingsTab; focusQuota?: boolean }
  | { kind: 'share'; docId?: string }
  | { kind: 'templates'; parentId: string | null };

export type WorkspaceDeepLinkIntent =
  | { target: 'overlay'; overlay: Exclude<WorkspaceOverlay, { kind: 'new-workspace' }> }
  | { target: 'drawer'; drawer: Exclude<RightDrawerTab, null> };

export function parseWorkspaceModalIntent(
  search: string,
  resolvedDocId: string | null,
): WorkspaceDeepLinkIntent | null {
  const params = new URLSearchParams(search);
  const modal = params.get('modal')?.trim() || '';
  if (!modal) return null;

  if (modal === 'settings') {
    return {
      target: 'overlay',
      overlay: { kind: 'settings', tab: parseSettingsTab(params.get('tab')) },
    };
  }
  if (modal === 'search') return { target: 'overlay', overlay: { kind: 'search' } };
  if (modal === 'templates') return { target: 'overlay', overlay: { kind: 'templates', parentId: null } };
  if (modal === 'topology') return { target: 'overlay', overlay: { kind: 'topology' } };
  if (modal === 'trash') return { target: 'overlay', overlay: { kind: 'trash' } };

  if (!resolvedDocId) return null;
  if (modal === 'comments') return { target: 'drawer', drawer: 'comments' };
  if (modal === 'version' || modal === 'versions') return { target: 'drawer', drawer: 'versions' };
  if (modal === 'audit') return { target: 'drawer', drawer: 'history' };
  if (modal === 'attachments') return { target: 'drawer', drawer: 'attachments' };
  if (modal === 'share') return { target: 'overlay', overlay: { kind: 'share' } };

  return null;
}

export function stripOneTimeWorkspaceParams(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('modal');
  params.delete('tab');
  const query = params.toString();
  return query ? `?${query}` : '';
}

export interface RunWorkspaceNavigationOptions {
  editNewDoc?: boolean;
  retry?: boolean;
  focusBody?: boolean;
  intent?: SearchResultIntent;
}

export interface RunWorkspaceNavigationDeps {
  getLocation: () => { pathname: string; search: string; hash: string };
  writePath: (path: string, mode: 'push' | 'replace') => void;
  nextRequestSeq: () => number;
  isRequestCurrent: (seq: number) => boolean;
  hasLoadedWorkspaceList: () => boolean;
  initStore: () => Promise<void>;
  getAuthorizedWorkspaceIds: () => readonly string[] | null;
  getActiveWorkspace: () => WorkspaceSummary | null;
  isDemoMode: () => boolean;
  lookupDocument: (docId: string) => Promise<{ workspaceId: string }>;
  loadWorkspace: (
    workspaceId: string,
    seedIfEmpty: boolean,
    forceReload: boolean,
  ) => Promise<WorkspaceLoadResult>;
  getVisibleDocumentWorkspaceId: (docId: string) => string | null;
  getFirstVisibleDocumentId: () => string | null;
  onBeforeResolve: (info: { fullRoute: string; hasDocId: boolean; focusBody: boolean }) => void;
  onStatusChange: (status: 'loading' | 'ready' | 'unavailable' | 'retryable') => void;
  onConsumeModalIntent: (intent: WorkspaceDeepLinkIntent) => boolean;
  onResolved: (payload: {
    workspaceId: string | null;
    previousWorkspaceId: string | undefined;
    docId: string | null;
    isFilesView: boolean;
    autoEditDocId: string;
    searchMatch: SearchResultIntent | null;
    canonicalPath: string;
  }) => void;
}

/**
 * 解析并水合当前工作空间地址：
 * 仅当 init 与 resolveWorkspaceRoute 均返回 'ready' 且成功消费一次性 modal/tab 后，
 * 才通过 replaceState 清理 ?modal 与 ?tab；若遇到 'retryable' / 'unavailable' / 'superseded'，
 * 完整保留地址栏中的深链参数以便用户点击“重试链接”。
 */
export async function runWorkspaceAddressNavigation(
  options: RunWorkspaceNavigationOptions,
  deps: RunWorkspaceNavigationDeps,
): Promise<void> {
  const { editNewDoc = false, retry = false, focusBody = false, intent } = options;
  const { pathname, search, hash } = deps.getLocation();
  const route = parseWorkspaceRoute(search);
  const request = deps.nextRequestSeq();
  const isCurrent = () => deps.isRequestCurrent(request);
  const previousWorkspaceId = deps.getActiveWorkspace()?.id;

  deps.onBeforeResolve({
    fullRoute: pathname + search,
    hasDocId: Boolean(route?.docId),
    focusBody: focusBody && !editNewDoc,
  });
  deps.onStatusChange('loading');

  if (retry || !deps.hasLoadedWorkspaceList()) {
    try {
      await deps.initStore();
    } catch {
      if (!isCurrent()) return;
      deps.onStatusChange('retryable');
      return;
    }
  }
  if (!isCurrent()) return;

  const result = await resolveWorkspaceRoute(
    route,
    {
      getAuthorizedWorkspaceIds: deps.getAuthorizedWorkspaceIds,
      getActiveWorkspaceId: () => deps.getActiveWorkspace()?.id || null,
      isDemoMode: deps.isDemoMode,
      lookupDocument: deps.lookupDocument,
      loadWorkspace: (id, seedIfEmpty) =>
        deps.loadWorkspace(id, seedIfEmpty, retry || Boolean(route?.docId && !deps.getVisibleDocumentWorkspaceId(route.docId))),
      getVisibleDocumentWorkspaceId: deps.getVisibleDocumentWorkspaceId,
      getFirstVisibleDocumentId: deps.getFirstVisibleDocumentId,
    },
    isCurrent,
  );
  if (!isCurrent() || result.status === 'superseded') return;
  deps.onStatusChange(result.status);
  if (result.status !== 'ready') return;

  const modalIntent = parseWorkspaceModalIntent(search, result.docId);
  const consumedModal = modalIntent ? deps.onConsumeModalIntent(modalIntent) : false;
  const cleanedSearch = consumedModal ? stripOneTimeWorkspaceParams(search) : search;
  const params = new URLSearchParams(cleanedSearch);
  const editFromShare = params.get('edit') === '1' && Boolean(route?.docId) && route?.docId === result.docId;
  params.delete('edit');
  const canonicalPath = buildWorkspacePath(result.workspaceId, result.docId, params.toString());
  deps.writePath(canonicalPath + hash, 'replace');

  const searchMatch =
    intent &&
    intent.docId === result.docId &&
    (!intent.workspaceId || intent.workspaceId === result.workspaceId)
      ? intent
      : null;

  deps.onResolved({
    workspaceId: result.workspaceId,
    previousWorkspaceId,
    docId: result.docId,
    isFilesView: !result.docId && new URLSearchParams(search).get('view') === 'files',
    autoEditDocId: editNewDoc || editFromShare ? result.docId || '' : '',
    searchMatch,
    canonicalPath,
  });
}
