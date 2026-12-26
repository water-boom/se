import { ApiRequestError } from './httpTransport';

export interface WorkspaceRoute {
  workspaceId: string | null;
  docId: string | null;
  openFirstDoc: boolean;
}

export type WorkspaceLoadResult = 'ready' | 'unavailable' | 'retryable' | 'superseded';
export type WorkspaceRouteResult =
  | { status: 'ready'; workspaceId: string | null; docId: string | null }
  | { status: Exclude<WorkspaceLoadResult, 'ready'> };

interface WorkspaceRouteAccess {
  getAuthorizedWorkspaceIds: () => readonly string[] | null;
  getActiveWorkspaceId: () => string | null;
  isDemoMode: () => boolean;
  lookupDocument: (docId: string) => Promise<{ workspaceId: string }>;
  loadWorkspace: (workspaceId: string, seedIfEmpty: boolean) => Promise<WorkspaceLoadResult>;
  getVisibleDocumentWorkspaceId: (docId: string) => string | null;
  getFirstVisibleDocumentId: () => string | null;
}

const ROUTE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const SHARE_PREFIX_PATTERN = /^(.*?)\/share(?:\/.*)?$/;

function normalizeBasePath(raw?: string): string {
  if (!raw) return '/';
  const withoutQueryOrHash = raw.split(/[?#]/)[0];
  if (
    !withoutQueryOrHash ||
    withoutQueryOrHash === '/' ||
    withoutQueryOrHash === './' ||
    withoutQueryOrHash === '.'
  ) {
    return '/';
  }
  const withoutIndex = withoutQueryOrHash.replace(/\/index\.html$/i, '');
  if (!withoutIndex || withoutIndex === '/') return '/';
  const trimmed = withoutIndex.replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}/` : '/';
}

function stripShareRouteSuffix(pathname: string): string {
  const pathOnly = pathname.split(/[?#]/)[0];
  const match = pathOnly.match(SHARE_PREFIX_PATTERN);
  return match ? (match[1] || '/') : pathOnly;
}

function readEnvBaseUrl(): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, unknown> }).env;
  const fromImportMeta = normalizeBasePath(typeof env?.BASE_URL === 'string' ? env.BASE_URL : '/');
  if (fromImportMeta !== '/') return fromImportMeta;
  const procEnv = (globalThis as { process?: { env?: Record<string, unknown> } }).process?.env;
  return normalizeBasePath(typeof procEnv?.BASE_URL === 'string' ? procEnv.BASE_URL : '/');
}

/** 解析应用挂载基路径（兼容反向代理子路径与 Vite BASE_URL），始终以 `/` 开头与结尾。 */
export function resolveAppBasePath(currentLocation?: string): string {
  if (currentLocation !== undefined) {
    return normalizeBasePath(stripShareRouteSuffix(currentLocation));
  }
  if (typeof window !== 'undefined' && window.location?.pathname) {
    const fromPathname = normalizeBasePath(stripShareRouteSuffix(window.location.pathname));
    if (fromPathname !== '/') return fromPathname;
  }
  return readEnvBaseUrl();
}

/** 基于当前应用基路径拼接站内相对路径（如 `share/<token>`）。 */
export function buildAppPath(relativePath = '', currentLocation?: string): string {
  const base = resolveAppBasePath(currentLocation);
  const cleanRelative = relativePath.replace(/^\/+/, '');
  return cleanRelative ? `${base}${cleanRelative}` : base;
}

export function parseWorkspaceRoute(search: string): WorkspaceRoute | null {
  const params = new URLSearchParams(search);
  const workspaceId = params.get('workspaceId');
  const view = params.get('view');
  const docId = view === 'dashboard' || view === 'files' ? null : params.get('docId');
  if (
    (workspaceId !== null && !ROUTE_ID.test(workspaceId)) ||
    (docId !== null && !ROUTE_ID.test(docId))
  ) {
    return null;
  }
  return { workspaceId, docId, openFirstDoc: view === 'editor' && !docId };
}

export function buildWorkspacePath(
  workspaceId: string | null | undefined,
  docId?: string | null,
  preservedSearch = '',
  currentLocation?: string,
): string {
  let searchPart = preservedSearch;
  let derivedLocation = currentLocation;

  if (preservedSearch.startsWith('/')) {
    const qIndex = preservedSearch.indexOf('?');
    if (qIndex >= 0) {
      if (derivedLocation === undefined) derivedLocation = preservedSearch.slice(0, qIndex) || '/';
      searchPart = preservedSearch.slice(qIndex);
    } else {
      if (derivedLocation === undefined) derivedLocation = preservedSearch;
      searchPart = '';
    }
  }

  const params = new URLSearchParams();
  if (workspaceId) params.set('workspaceId', workspaceId);
  if (docId) params.set('docId', docId);
  new URLSearchParams(searchPart).forEach((value, key) => {
    if (key !== 'workspaceId' && key !== 'docId' && !(docId && key === 'view')) {
      params.append(key, value);
    }
  });
  const query = params.toString();
  const base = resolveAppBasePath(derivedLocation);
  return query ? `${base}?${query}` : base;
}

export function writeWorkspacePath(
  path: string,
  mode: 'push' | 'replace',
  browser: Pick<Window, 'history' | 'location'> = window,
): void {
  const { pathname, search, hash } = browser.location;
  if (path === `${pathname}${search}${hash}`) return;
  if (mode === 'replace') browser.history.replaceState(browser.history.state, '', path);
  else browser.history.pushState(null, '', path);
}

/** 清理查询参数中的旧空间/文档路由，同时保留应用子路径与 `#invite=...` 等 hash。 */
export function clearWorkspaceSearchPreservingHash(
  browser: Pick<Window, 'history' | 'location'> = window,
): string {
  const nextPath = `${resolveAppBasePath(browser.location.pathname)}${browser.location.hash || ''}`;
  writeWorkspacePath(nextPath, 'replace', browser);
  return nextPath;
}

export function isUnavailableRouteError(error: unknown): boolean {
  return error instanceof ApiRequestError && (error.status === 403 || error.status === 404);
}

/** Only a fresh membership list and its server-filtered tree may select a document. */
export async function resolveWorkspaceRoute(
  route: WorkspaceRoute | null,
  access: WorkspaceRouteAccess,
  isCurrent: () => boolean,
): Promise<WorkspaceRouteResult> {
  if (!isCurrent()) return { status: 'superseded' };
  if (!route) return { status: 'unavailable' };

  const authorizedIds = access.getAuthorizedWorkspaceIds();
  if (authorizedIds === null) return { status: 'retryable' };

  let workspaceId = route.workspaceId;
  try {
    if (!workspaceId && route.docId && !access.isDemoMode()) {
      if (authorizedIds.length === 0) return { status: 'unavailable' };
      // Resolve legacy ?docId= at the existing authorization boundary. Never scan other spaces.
      const resolved = await access.lookupDocument(route.docId);
      if (!isCurrent()) return { status: 'superseded' };
      if (!resolved?.workspaceId || !ROUTE_ID.test(resolved.workspaceId)) {
        return { status: 'retryable' };
      }
      workspaceId = resolved.workspaceId;
    }

    if (!workspaceId) {
      const currentWorkspaceId = access.getActiveWorkspaceId();
      workspaceId =
        currentWorkspaceId && authorizedIds.includes(currentWorkspaceId)
          ? currentWorkspaceId
          : authorizedIds[0] ?? null;
    }
    if (!workspaceId) {
      return route.docId
        ? { status: 'unavailable' }
        : { status: 'ready', workspaceId: null, docId: null };
    }
    if (!authorizedIds.includes(workspaceId)) return { status: 'unavailable' };

    const status = await access.loadWorkspace(workspaceId, !route.docId);
    if (!isCurrent()) return { status: 'superseded' };
    if (status !== 'ready') return { status };

    const docId = route.docId || (route.openFirstDoc ? access.getFirstVisibleDocumentId() : null);
    if (docId && access.getVisibleDocumentWorkspaceId(docId) !== workspaceId) {
      return { status: 'unavailable' };
    }
    return { status: 'ready', workspaceId, docId };
  } catch (error) {
    if (!isCurrent()) return { status: 'superseded' };
    return { status: isUnavailableRouteError(error) ? 'unavailable' : 'retryable' };
  }
}
