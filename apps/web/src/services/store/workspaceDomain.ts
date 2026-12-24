import {
  AttachmentDto,
  AuditLogDto,
  UserRole,
  WorkspaceAttachmentQueryDto,
  WorkspaceMemberDto,
  WorkspaceStorageStatsDto,
  WorkspaceSummary,
  normalizeDocPermission,
} from '@syncnote/shared';
import { apiClient } from '../apiClient';
import { isDemoEnabled } from '../../config/demo';
import { createDemoTree, createDemoWorkspace } from '../demoSeed';
import { isUnavailableRouteError, type WorkspaceLoadResult } from '../workspaceNavigation';
import { applyDemoEnrichmentsToTree } from './demoEnrichments';
import type { ExtendedDocNode } from './models';
import {
  canUseOfflineFallback,
  getActiveWorkspaceFromCtx,
  isOfflineOrUnavailableError,
  notifyStore,
  saveStoreToStorage,
  type StoreContext,
} from './storeContext';
import { findDocsByIdsInTree, mapRawDocNodes } from './treeHelpers';

export function seedDemoWorkspaceIfEmpty(ctx: StoreContext): void {
  if (ctx.workspaces.length === 0) {
    const demoWs = createDemoWorkspace();
    ctx.workspaces = [demoWs];
    ctx.activeWorkspaceId = demoWs.id;
  }
  if (ctx.tree.length === 0) {
    ctx.tree = createDemoTree(ctx.activeWorkspaceId);
    applyDemoEnrichmentsToTree(ctx.tree, ctx.locks, true);
    ctx.favorites = [ctx.tree[0]];
    ctx.comments['doc-welcome'] = [
      {
        id: 'comment-demo-1',
        docId: 'doc-welcome',
        parentId: null,
        anchorMarkId: null,
        content: '离线体验模式下可浏览排版规范、大纲导航与本地导出能力。',
        isResolved: false,
        authorId: 'user-demo',
        authorName: '建筑师助手',
        authorAvatar: null,
        replies: [],
        createdAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];
    ctx.members[ctx.activeWorkspaceId] = [
      {
        id: 'member-demo',
        userId: 'user-demo',
        email: 'demo@noter.app',
        username: '体验用户',
        avatarUrl: '/avatars/slate.svg',
        role: UserRole.OWNER,
        joinedAt: new Date().toISOString(),
      },
    ];
  } else if (applyDemoEnrichmentsToTree(ctx.tree, ctx.locks, false)) {
    saveStoreToStorage(ctx);
  }
}

export function resetWorkspaceSelection(ctx: StoreContext, id: string): void {
  ctx.workspaceSelectionGeneration += 1;
  ctx.activeWorkspaceId = id;
  ctx.loadedWorkspaceId = null;
  ctx.workspaceLoad = null;
  ctx.tree = [];
  ctx.favorites = [];
  ctx.favoriteItems.clear();
  ctx.trash = [];
  ctx.tags = [];
  ctx.locks = {};
  ctx.effectivePermissions = {};
}

export async function initializeStore(
  ctx: StoreContext,
  generation: number,
  loadActiveWorkspace = true,
): Promise<void> {
  if (ctx.isDemoMode) {
    seedDemoWorkspaceIfEmpty(ctx);
    ctx.workspaceListLoaded = true;
    ctx.loadedWorkspaceId = ctx.activeWorkspaceId;
    notifyStore(ctx);
    return;
  }

  try {
    await apiClient.ensureAuth();
    if (generation !== ctx.sessionGeneration) return;

    let wsList = await apiClient.listWorkspaces();
    if (generation !== ctx.sessionGeneration) return;
    if (!Array.isArray(wsList)) throw new Error('无法读取工作空间列表');
    if (wsList.length === 0) {
      const defaultWs = await apiClient.createWorkspace(
        'Noter 研发工坊',
        `noter-studio-${Date.now().toString(36)}`,
      );
      if (generation !== ctx.sessionGeneration) return;
      wsList = [defaultWs];
    }
    ctx.workspaces = wsList;
    ctx.workspaceListLoaded = true;
    ctx.lastError = null;

    if (!wsList.some((w) => w.id === ctx.activeWorkspaceId)) {
      resetWorkspaceSelection(ctx, wsList[0].id);
    }

    if (loadActiveWorkspace) {
      await ctx.ops.setActiveWorkspace(ctx.activeWorkspaceId);
    }
    if (generation !== ctx.sessionGeneration) return;
    notifyStore(ctx);
  } catch (err) {
    if (generation !== ctx.sessionGeneration) return;
    if (isDemoEnabled && ctx.storageUserId === null && isOfflineOrUnavailableError(err)) {
      seedDemoWorkspaceIfEmpty(ctx);
      ctx.workspaceListLoaded = true;
      ctx.loadedWorkspaceId = ctx.activeWorkspaceId;
      notifyStore(ctx);
      return;
    }
    ctx.lastError = err instanceof Error ? err.message : '工作空间数据同步失败';
    notifyStore(ctx);
  }
}

export function initStore(
  ctx: StoreContext,
  { loadActiveWorkspace = true } = {},
): Promise<void> {
  if (ctx.initPromise) return ctx.initPromise;
  const generation = ctx.sessionGeneration;
  const task = initializeStore(ctx, generation, loadActiveWorkspace);
  ctx.initPromise = task;
  void task.finally(() => {
    if (ctx.initPromise === task) ctx.initPromise = null;
  });
  return task;
}

export async function refreshWorkspaceData(
  ctx: StoreContext,
  wsId: string,
  seedIfEmpty = true,
): Promise<WorkspaceLoadResult> {
  if (ctx.isDemoMode) return 'ready';
  const generation = ctx.sessionGeneration;
  const selection = ctx.workspaceSelectionGeneration;
  const isCurrent = () =>
    generation === ctx.sessionGeneration &&
    selection === ctx.workspaceSelectionGeneration &&
    ctx.activeWorkspaceId === wsId;
  if (!isCurrent()) return 'superseded';

  try {
    let rawTree = await apiClient.getTree(wsId);
    if (!isCurrent()) return 'superseded';
    if (
      Array.isArray(rawTree) &&
      rawTree.length === 0 &&
      seedIfEmpty &&
      getActiveWorkspaceFromCtx(ctx)?.role !== UserRole.VIEWER
    ) {
      await apiClient.createDocument({
        workspaceId: wsId,
        title: '快速上手与操作指南',
        initialAst: {
          type: 'doc',
          content: [
            {
              type: 'heading',
              attrs: { level: 2 },
              content: [{ type: 'text', text: '欢迎来到 Noter 协同知识库' }],
            },
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: '这是为新空间自动创建的起步文档。你可以直接点击右上角“编辑”按钮开始撰写或修改本页。',
                },
              ],
            },
            {
              type: 'bulletList',
              content: [
                {
                  type: 'listItem',
                  content: [
                    {
                      type: 'paragraph',
                      content: [
                        { type: 'text', text: '快速排版：', marks: [{ type: 'bold' }] },
                        { type: 'text', text: '在行首输入 ' },
                        { type: 'text', text: '/', marks: [{ type: 'code' }] },
                        { type: 'text', text: ' 呼出斜杠菜单，插入标题、代码块、公式、原生表格与多维看板。' },
                      ],
                    },
                  ],
                },
                {
                  type: 'listItem',
                  content: [
                    {
                      type: 'paragraph',
                      content: [
                        { type: 'text', text: '全局搜索：', marks: [{ type: 'bold' }] },
                        { type: 'text', text: '按 ' },
                        { type: 'text', text: 'Ctrl+K', marks: [{ type: 'code' }] },
                        { type: 'text', text: '（macOS 为 ⌘K）检索跨空间文档、标签与正文片段。' },
                      ],
                    },
                  ],
                },
                {
                  type: 'listItem',
                  content: [
                    {
                      type: 'paragraph',
                      content: [
                        { type: 'text', text: '治理与分享：', marks: [{ type: 'bold' }] },
                        { type: 'text', text: '支持定稿锁定、前向版本对比恢复、三层权限白名单及受控外链分享。' },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      });
      if (!isCurrent()) return 'superseded';
      rawTree = await apiClient.getTree(wsId);
      if (!isCurrent()) return 'superseded';
    }
    if (!Array.isArray(rawTree)) throw new Error('无法读取知识目录');
    ctx.tree = mapRawDocNodes(rawTree as any[]);
    const initLocks = (nodes: ExtendedDocNode[]) => {
      for (const n of nodes) {
        ctx.locks[n.id] = n.isLocked
          ? {
              docId: n.id,
              isLocked: true,
              lockedBy: n.lockedBy,
              lockedByName: ctx.locks[n.id]?.lockedByName || '协作者',
              lockedAt: n.lockedAt ?? null,
              lockReason: n.lockReason ?? null,
              reviewAt: n.reviewAt ?? null,
            }
          : {
              docId: n.id,
              isLocked: false,
              lockedBy: null,
              lockedByName: null,
              lockedAt: null,
              lockReason: null,
              reviewAt: n.reviewAt ?? null,
            };
        if (n.children?.length) initLocks(n.children);
      }
    };
    initLocks(ctx.tree);

    const [favRes, tagRes, trashRes, memberRes] = await Promise.allSettled([
      apiClient.getFavorites(wsId),
      apiClient.getTags(wsId),
      apiClient.getTrashList(wsId),
      apiClient.listMembers(wsId),
    ]);
    if (!isCurrent()) return 'superseded';

    if (favRes.status === 'fulfilled') {
      const favMap = new Set(favRes.value.map((f) => f.docId));
      ctx.favoriteItems = new Map(favRes.value.map((item) => [item.docId, item]));
      const visibleNodes = new Map(
        findDocsByIdsInTree(ctx.tree, favMap).map((node) => [node.id, node]),
      );
      ctx.favorites = favRes.value.flatMap((item) => {
        const node = visibleNodes.get(item.docId);
        return node ? [node] : [];
      });
      const markFavorites = (nodes: ExtendedDocNode[]) =>
        nodes.forEach((node) => {
          node.isFavorite = favMap.has(node.id);
          if (node.children) markFavorites(node.children);
        });
      markFavorites(ctx.tree);
    }
    if (tagRes.status === 'fulfilled' && Array.isArray(tagRes.value)) {
      ctx.tags = tagRes.value.map((t) => ({ id: t.id, name: t.name, color: t.color }));
    }
    if (trashRes.status === 'fulfilled') {
      ctx.trash = trashRes.value.map((t) => ({
        id: t.id,
        workspaceId: t.workspaceId,
        title: t.title,
        parentId: t.parentId,
        treePath: t.treePath,
        deletedAt: t.updatedAt,
        ...(t.effectivePermission
          ? { effectivePermission: normalizeDocPermission(t.effectivePermission) }
          : {}),
      }));
    }
    if (memberRes.status === 'fulfilled') {
      ctx.members[wsId] = memberRes.value;
    }

    ctx.loadedWorkspaceId = wsId;
    ctx.lastError = null;
    notifyStore(ctx);
    return 'ready';
  } catch (err) {
    if (!isCurrent()) return 'superseded';
    ctx.lastError = err instanceof Error ? err.message : '加载工作区目录失败';
    notifyStore(ctx);
    return isUnavailableRouteError(err) ? 'unavailable' : 'retryable';
  }
}

export function getWorkspaces(ctx: StoreContext): WorkspaceSummary[] {
  return ctx.workspaces;
}

export function hasLoadedWorkspaceList(ctx: StoreContext): boolean {
  return ctx.workspaceListLoaded;
}

export function hasLoadedActiveWorkspaceTree(ctx: StoreContext): boolean {
  return (
    ctx.workspaceListLoaded &&
    (ctx.isDemoMode ||
      (ctx.loadedWorkspaceId !== null && ctx.loadedWorkspaceId === ctx.activeWorkspaceId))
  );
}

export function getActiveWorkspace(ctx: StoreContext): WorkspaceSummary | null {
  return getActiveWorkspaceFromCtx(ctx);
}

export async function setActiveWorkspace(
  ctx: StoreContext,
  id: string,
  { seedIfEmpty = true, forceReload = false } = {},
): Promise<WorkspaceLoadResult> {
  if (!ctx.workspaces.some((workspace) => workspace.id === id)) return 'unavailable';

  if (ctx.activeWorkspaceId === id) {
    if (ctx.workspaceLoad?.id === id) return ctx.workspaceLoad.promise;
    if (ctx.isDemoMode || (!forceReload && ctx.loadedWorkspaceId === id)) return 'ready';
  }

  resetWorkspaceSelection(ctx, id);
  notifyStore(ctx);
  const promise = ctx.ops.refreshWorkspaceData(id, seedIfEmpty);
  ctx.workspaceLoad = { id, promise };
  try {
    return await promise;
  } finally {
    if (ctx.workspaceLoad?.promise === promise) ctx.workspaceLoad = null;
  }
}

export async function createWorkspace(
  ctx: StoreContext,
  name: string,
  slug: string,
): Promise<WorkspaceSummary> {
  const generation = ctx.sessionGeneration;
  try {
    const ws = await apiClient.createWorkspace(name, slug);
    if (generation !== ctx.sessionGeneration) return ws;
    ctx.workspaces = [...ctx.workspaces, ws];
    await ctx.ops.setActiveWorkspace(ws.id);
    return ws;
  } catch (err: any) {
    if (!canUseOfflineFallback(ctx, err)) {
      throw err;
    }
    const fallbackWs: WorkspaceSummary = {
      id: `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      slug,
      ownerId: 'user-default',
      icon: '📚',
      role: UserRole.OWNER,
      createdAt: new Date().toISOString(),
    };
    ctx.workspaces = [...ctx.workspaces, fallbackWs];
    resetWorkspaceSelection(ctx, fallbackWs.id);
    notifyStore(ctx);
    return fallbackWs;
  }
}

export async function updateWorkspace(
  ctx: StoreContext,
  wsId: string,
  dto: { name?: string; icon?: string; storageQuotaBytes?: number },
): Promise<WorkspaceSummary> {
  const ws = ctx.workspaces.find((w) => w.id === wsId);
  if (!ws) throw new Error('未找到指定的工作空间');
  const prevName = ws.name;
  const prevIcon = ws.icon;
  const prevQuota = ws.storageQuotaBytes;

  if (dto.name !== undefined) ws.name = dto.name;
  if (dto.icon !== undefined) ws.icon = dto.icon;
  if (dto.storageQuotaBytes !== undefined) ws.storageQuotaBytes = dto.storageQuotaBytes;
  ctx.workspaces = [...ctx.workspaces];
  notifyStore(ctx);

  try {
    const realWs = await apiClient.updateWorkspace(wsId, dto);
    ws.name = realWs.name;
    ws.icon = realWs.icon;
    if (realWs.storageQuotaBytes !== undefined) ws.storageQuotaBytes = realWs.storageQuotaBytes;
    ctx.workspaces = [...ctx.workspaces];
    notifyStore(ctx);
    return realWs;
  } catch (e: any) {
    if (!canUseOfflineFallback(ctx, e)) {
      ws.name = prevName;
      ws.icon = prevIcon;
      ws.storageQuotaBytes = prevQuota;
      ctx.workspaces = [...ctx.workspaces];
      notifyStore(ctx);
      throw e;
    }
    return ws;
  }
}

export async function deleteWorkspace(ctx: StoreContext, wsId: string): Promise<boolean> {
  try {
    await apiClient.deleteWorkspace(wsId);
  } catch (e: any) {
    if (!canUseOfflineFallback(ctx, e)) {
      throw e;
    }
  }

  delete ctx.members[wsId];
  const wasActive = ctx.activeWorkspaceId === wsId;
  ctx.workspaces = ctx.workspaces.filter((w) => w.id !== wsId);
  if (ctx.workspaces.length === 0) {
    const fallback = await ctx.ops.createWorkspace(
      '默认团队空间',
      `default-${Date.now().toString(36)}`,
    );
    if (ctx.activeWorkspaceId !== fallback.id) {
      resetWorkspaceSelection(ctx, fallback.id);
    }
  } else if (wasActive) {
    await ctx.ops.setActiveWorkspace(ctx.workspaces[0].id);
  }
  notifyStore(ctx);
  return true;
}

export async function getAuditLogs(
  ctx: StoreContext,
  wsId?: string,
  query?: { docId?: string; action?: string; limit?: number; offset?: number },
): Promise<AuditLogDto[]> {
  const targetWsId = wsId || ctx.activeWorkspaceId;
  if (!targetWsId || ctx.isDemoMode) throw new Error('审计记录仅在团队空间可用。');
  return apiClient.getAuditLogs(targetWsId, query);
}

export async function getStorageStats(
  ctx: StoreContext,
  wsId?: string,
): Promise<WorkspaceStorageStatsDto> {
  const targetWsId = wsId || ctx.activeWorkspaceId;
  if (!targetWsId || ctx.isDemoMode) throw new Error('存储用量仅在团队空间可用。');
  return apiClient.getWorkspaceStorageStats(targetWsId);
}

export async function getWorkspaceAttachments(
  ctx: StoreContext,
  wsId?: string,
  query?: WorkspaceAttachmentQueryDto,
): Promise<AttachmentDto[]> {
  const targetWsId = wsId || ctx.activeWorkspaceId;
  if (!targetWsId || ctx.isDemoMode) throw new Error('共享资料仅在团队空间可用。');
  return apiClient.getWorkspaceAttachments(targetWsId, query);
}

export async function deleteAttachment(attId: string): Promise<boolean> {
  const res = await apiClient.deleteAttachment(attId);
  return res.success;
}

export function getMembers(ctx: StoreContext, wsId?: string): WorkspaceMemberDto[] {
  const targetWsId = wsId || ctx.activeWorkspaceId || 'ws-default';
  return ctx.members[targetWsId] || [];
}

export function setMembers(ctx: StoreContext, wsId: string, members: WorkspaceMemberDto[]): void {
  ctx.members[wsId] = members;
  notifyStore(ctx);
}

export async function inviteMember(
  ctx: StoreContext,
  email: string,
  role: UserRole,
  wsId?: string,
): Promise<WorkspaceMemberDto> {
  const targetWsId = wsId || ctx.activeWorkspaceId || 'ws-default';
  if (!ctx.members[targetWsId]) ctx.members[targetWsId] = [];

  try {
    const realMember = await apiClient.addMember(targetWsId, email, role.toString());
    ctx.members[targetWsId] = [
      ...ctx.members[targetWsId].filter(
        (m) => m.id !== realMember.id && m.userId !== realMember.userId,
      ),
      realMember,
    ];
    notifyStore(ctx);
    return realMember;
  } catch (err: any) {
    if (canUseOfflineFallback(ctx, err)) {
      const fallbackMember: WorkspaceMemberDto = {
        id: `mem-${Date.now()}`,
        userId: `user-${Date.now()}`,
        email,
        username: email.split('@')[0],
        avatarUrl: '/avatars/blue.svg',
        role,
        joinedAt: new Date().toISOString(),
      };
      ctx.members[targetWsId] = [...ctx.members[targetWsId], fallbackMember];
      notifyStore(ctx);
      return fallbackMember;
    }
    throw err;
  }
}

export async function updateMemberRole(
  ctx: StoreContext,
  memberId: string,
  newRole: UserRole,
  wsId?: string,
): Promise<WorkspaceMemberDto> {
  const targetWsId = wsId || ctx.activeWorkspaceId || 'ws-default';
  const list = ctx.members[targetWsId] || [];
  const prevMember = list.find((item) => item.id === memberId);
  const oldRole = prevMember?.role;

  if (prevMember) {
    prevMember.role = newRole;
    ctx.members[targetWsId] = [...list];
    notifyStore(ctx);
  }

  try {
    const updated = await apiClient.updateMemberRole(targetWsId, memberId, newRole.toString());
    if (prevMember) prevMember.role = updated.role;
    ctx.members[targetWsId] = [...(ctx.members[targetWsId] || [])];
    notifyStore(ctx);
    return updated;
  } catch (e: any) {
    if (!canUseOfflineFallback(ctx, e)) {
      if (prevMember && oldRole !== undefined) {
        prevMember.role = oldRole;
        ctx.members[targetWsId] = [...(ctx.members[targetWsId] || [])];
        notifyStore(ctx);
      }
      throw e;
    }
    return prevMember!;
  }
}

export async function removeMember(
  ctx: StoreContext,
  memberId: string,
  wsId?: string,
): Promise<boolean> {
  const targetWsId = wsId || ctx.activeWorkspaceId || 'ws-default';
  const originalList = ctx.members[targetWsId] ? [...ctx.members[targetWsId]] : [];

  if (ctx.members[targetWsId]) {
    ctx.members[targetWsId] = ctx.members[targetWsId].filter((m) => m.id !== memberId);
    notifyStore(ctx);
  }

  try {
    await apiClient.removeMember(targetWsId, memberId);
    return true;
  } catch (e: any) {
    if (!canUseOfflineFallback(ctx, e)) {
      ctx.members[targetWsId] = originalList;
      notifyStore(ctx);
      throw e;
    }
    return true;
  }
}
