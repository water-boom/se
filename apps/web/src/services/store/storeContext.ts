import type {
  CommentDto,
  DocPermission,
  DocumentVersionDetail,
  FavoriteItemDto,
  WorkspaceMemberDto,
  WorkspaceSummary,
} from '@syncnote/shared';
import { ApiRequestError } from '../apiClient';
import { isDemoEnabled } from '../../config/demo';
import { clearAttachmentUrlCache } from '../attachmentUrlCache';
import { DEFAULT_DEMO_TAGS } from '../demoSeed';
import type { WorkspaceLoadResult } from '../workspaceNavigation';
import type { DocShareItem, ExtendedDocNode, LockState, TagItem, TrashItem } from './models';
import { loadUserCacheFromStorage, saveUserCacheToStorage } from './persistenceStorage';

export const STORAGE_KEY = 'syncnote_local_cache_v2';

export interface CreateDocOptions {
  initialAst?: Record<string, any>;
  icon?: string | null;
  cover?: string | null;
  contentMd?: string;
}

export type DocNodeWithAst = ExtendedDocNode & { contentAst?: Record<string, any> };

export interface StoreOps {
  findDoc: (id: string) => ExtendedDocNode | null;
  getAllDocs: () => ExtendedDocNode[];
  refreshWorkspaceData: (wsId: string, seedIfEmpty?: boolean) => Promise<WorkspaceLoadResult>;
  setActiveWorkspace: (
    id: string,
    options?: { seedIfEmpty?: boolean; forceReload?: boolean },
  ) => Promise<WorkspaceLoadResult>;
  createWorkspace: (name: string, slug: string) => Promise<WorkspaceSummary>;
  updateDocTitle: (id: string, title: string) => Promise<void>;
  updateDocContent: (id: string, contentMd: string, contentAst?: Record<string, any>) => void;
  releaseLock: (docId: string) => Promise<void>;
  createTag: (name: string, color: string) => TagItem;
  attachTag: (docId: string, tagId: string) => void;
  search: (query: string) => { doc: ExtendedDocNode; matchedSnippet: string }[];
}

export interface StoreContext {
  storageKey: string | null;
  storageUserId: string | null;
  isDemoMode: boolean;
  lastError: string | null;
  sessionGeneration: number;
  initPromise: Promise<void> | null;
  workspaceListLoaded: boolean;
  workspaceSelectionGeneration: number;
  loadedWorkspaceId: string | null;
  workspaceLoad: { id: string; promise: Promise<WorkspaceLoadResult> } | null;
  titleUpdates: Map<string, Promise<void>>;
  documentSaveBarriers: Map<string, () => Promise<void>>;
  tree: ExtendedDocNode[];
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string;
  favorites: ExtendedDocNode[];
  favoriteItems: Map<string, FavoriteItemDto>;
  trash: TrashItem[];
  tags: TagItem[];
  members: Record<string, WorkspaceMemberDto[]>;
  comments: Record<string, CommentDto[]>;
  versions: Record<string, DocumentVersionDetail[]>;
  shares: Record<string, DocShareItem[]>;
  locks: Record<string, LockState>;
  effectivePermissions: Record<string, DocPermission>;
  listeners: Set<() => void>;
  version: number;
  ops: StoreOps;
}

export function createStoreContext(ops: StoreOps): StoreContext {
  return {
    storageKey: null,
    storageUserId: null,
    isDemoMode: false,
    lastError: null,
    sessionGeneration: 0,
    initPromise: null,
    workspaceListLoaded: false,
    workspaceSelectionGeneration: 0,
    loadedWorkspaceId: null,
    workspaceLoad: null,
    titleUpdates: new Map(),
    documentSaveBarriers: new Map(),
    tree: [],
    workspaces: [],
    activeWorkspaceId: '',
    favorites: [],
    favoriteItems: new Map(),
    trash: [],
    tags: [...DEFAULT_DEMO_TAGS],
    members: {},
    comments: {},
    versions: {},
    shares: {},
    locks: {},
    effectivePermissions: {},
    listeners: new Set(),
    version: 0,
    ops,
  };
}

export function isCreateDocOptions(value: unknown): value is CreateDocOptions {
  if (!value || typeof value !== 'object') return false;
  return 'initialAst' in value || 'icon' in value || 'cover' in value || 'contentMd' in value;
}

export function isOfflineOrUnavailableError(e: any): boolean {
  if (e instanceof TypeError && e.message?.includes('fetch')) return true;
  if (
    e instanceof ApiRequestError &&
    (e.status === 501 || e.status === 502 || e.status === 503 || e.status === 504)
  ) {
    return true;
  }
  if ((e as any)?.code === 'ECONNREFUSED' || (e as any)?.code === 'ENOTFOUND') return true;
  return false;
}

/**
 * 仅在显式体验模式或未绑真实账号的离线单测沙箱下允许本地兜底，已登录真实会话不伪造虚假 ID/数据。
 */
export function canUseOfflineFallback(ctx: StoreContext, err: any): boolean {
  return (
    isOfflineOrUnavailableError(err) &&
    (ctx.isDemoMode || ctx.storageUserId === null)
  );
}

export function loadStoreFromStorage(ctx: StoreContext): void {
  const parsed = loadUserCacheFromStorage(ctx.storageKey);
  if (!parsed) return;
  if (parsed.tree) ctx.tree = parsed.tree;
  if (parsed.workspaces) ctx.workspaces = parsed.workspaces;
  if (parsed.activeWorkspaceId) ctx.activeWorkspaceId = parsed.activeWorkspaceId;
  if (parsed.favorites) ctx.favorites = parsed.favorites;
  if (parsed.trash) ctx.trash = parsed.trash;
  if (parsed.tags) ctx.tags = parsed.tags;
  if (parsed.members) ctx.members = parsed.members;
  if (parsed.comments) ctx.comments = parsed.comments;
  if (parsed.versions) ctx.versions = parsed.versions;
  if (parsed.shares) ctx.shares = parsed.shares;
  if (parsed.locks) ctx.locks = parsed.locks;
}

export function saveStoreToStorage(ctx: StoreContext): void {
  saveUserCacheToStorage(ctx.storageKey, {
    tree: ctx.tree,
    workspaces: ctx.workspaces,
    activeWorkspaceId: ctx.activeWorkspaceId,
    favorites: ctx.favorites,
    trash: ctx.trash,
    tags: ctx.tags,
    members: ctx.members,
    comments: ctx.comments,
    versions: ctx.versions,
    shares: ctx.shares,
    locks: ctx.locks,
  });
}

export function notifyStore(ctx: StoreContext): void {
  ctx.version += 1;
  saveStoreToStorage(ctx);
  ctx.listeners.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      console.error('Listener notification error:', e);
    }
  });
}

export function prepareStoreUser(ctx: StoreContext, userId: string): void {
  if (ctx.storageUserId === userId) return;
  ctx.sessionGeneration++;
  ctx.documentSaveBarriers.clear();
  clearAttachmentUrlCache();
  ctx.initPromise = null;
  ctx.workspaceListLoaded = false;
  ctx.loadedWorkspaceId = null;
  ctx.workspaceLoad = null;
  ctx.storageUserId = userId;
  ctx.isDemoMode = isDemoEnabled && userId === 'user-demo';
  ctx.lastError = null;
  ctx.storageKey = `${STORAGE_KEY}:${userId}`;
  ctx.tree = [];
  ctx.workspaces = [];
  ctx.activeWorkspaceId = '';
  ctx.favorites = [];
  ctx.favoriteItems.clear();
  ctx.trash = [];
  ctx.tags = [...DEFAULT_DEMO_TAGS];
  ctx.members = {};
  ctx.comments = {};
  ctx.versions = {};
  ctx.shares = {};
  ctx.locks = {};
  ctx.effectivePermissions = {};
  ctx.version += 1;
  loadStoreFromStorage(ctx);
}

export function suspendStoreUser(ctx: StoreContext): void {
  ctx.sessionGeneration++;
  ctx.documentSaveBarriers.clear();
  clearAttachmentUrlCache();
  ctx.storageUserId = null;
  ctx.storageKey = null;
  ctx.isDemoMode = false;
  ctx.lastError = null;
  ctx.initPromise = null;
  ctx.workspaceListLoaded = false;
  ctx.loadedWorkspaceId = null;
  ctx.workspaceLoad = null;
  ctx.effectivePermissions = {};
  ctx.version += 1;
}

export function getActiveWorkspaceFromCtx(ctx: StoreContext): WorkspaceSummary | null {
  return ctx.workspaces.find((w) => w.id === ctx.activeWorkspaceId) || ctx.workspaces[0] || null;
}
