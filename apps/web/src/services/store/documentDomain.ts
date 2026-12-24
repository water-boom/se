import {
  UpdateDocumentMetaDto,
  astToMarkdown,
  generateRankBetween,
  normalizeDocPermission,
} from '@syncnote/shared';
import { apiClient } from '../apiClient';
import type { BreadcrumbItem, ExtendedDocNode, TrashItem } from './models';
import {
  canUseOfflineFallback,
  isCreateDocOptions,
  notifyStore,
  type CreateDocOptions,
  type DocNodeWithAst,
  type StoreContext,
} from './storeContext';
import {
  collectAllDocsFromTree,
  findDocInTree,
  getAdjacentDocsInTree,
  getBreadcrumbTrailFromTree,
  removeDocFromTree,
  syncLocksToTree,
} from './treeHelpers';

export function getTree(ctx: StoreContext): ExtendedDocNode[] {
  syncLocksToTree(ctx.tree, ctx.locks);
  return ctx.tree;
}

export function getAllDocs(ctx: StoreContext): ExtendedDocNode[] {
  return collectAllDocsFromTree(ctx.tree);
}

export function findDoc(ctx: StoreContext, id: string): ExtendedDocNode | null {
  return findDocInTree(ctx.tree, id);
}

export function getParentDoc(ctx: StoreContext, docId: string): ExtendedDocNode | null {
  const current = ctx.ops.findDoc(docId);
  if (!current?.parentId) return null;
  return ctx.ops.findDoc(current.parentId);
}

export function getBreadcrumbTrail(ctx: StoreContext, docId: string): BreadcrumbItem[] {
  return getBreadcrumbTrailFromTree(ctx.tree, docId);
}

export function getAdjacentDocs(
  ctx: StoreContext,
  docId: string,
): { prev: ExtendedDocNode | null; next: ExtendedDocNode | null } {
  return getAdjacentDocsInTree(ctx.tree, docId);
}

export async function createDoc(
  ctx: StoreContext,
  arg1?: string | null,
  arg2?: string,
  isRestricted = false,
  optionsOrAst?: CreateDocOptions | Record<string, any>,
): Promise<ExtendedDocNode> {
  const options: CreateDocOptions | undefined = optionsOrAst
    ? isCreateDocOptions(optionsOrAst)
      ? optionsOrAst
      : { initialAst: optionsOrAst }
    : undefined;
  let parentId: string | null = null;
  let title = '未命名知识页';

  if (arg1 !== undefined && arg1 !== null) {
    if (arg2 !== undefined) {
      if (ctx.ops.findDoc(arg1) || arg1.startsWith('doc-') || arg1.includes('-')) {
        parentId = arg1;
        title = arg2;
      } else {
        title = arg1;
        parentId = arg2;
      }
    } else {
      title = arg1;
    }
  } else if (arg2 !== undefined) {
    title = arg2;
  }

  const wsId = ctx.activeWorkspaceId || ctx.workspaces[0]?.id || 'ws-default';
  const buildOfflineCreated = () => {
    const newId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const offlineContentMd =
      options?.contentMd ||
      (options?.initialAst ? astToMarkdown(options.initialAst) : undefined);
    return {
      id: newId,
      parentId: parentId || null,
      workspaceId: wsId,
      title: title || '未命名知识页',
      treePath: parentId ? `/${parentId}/${newId}/` : `/${newId}/`,
      rank: generateRankBetween(
        (parentId ? ctx.ops.findDoc(parentId)?.children : ctx.tree)?.at(-1)?.rank,
      ),
      ...(options?.icon !== undefined ? { icon: options.icon } : {}),
      ...(options?.cover !== undefined ? { cover: options.cover } : {}),
      ...(offlineContentMd ? { contentMd: offlineContentMd } : {}),
      ...(options?.initialAst ? { contentAst: options.initialAst } : {}),
      isRestricted: Boolean(isRestricted),
      isLocked: false,
      lockedBy: null,
      children: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  };

  let created: any;
  if (ctx.isDemoMode) {
    created = buildOfflineCreated();
  } else {
    try {
      created = await apiClient.createDocument({
        workspaceId: wsId,
        parentId,
        title: title || '未命名知识页',
        ...(isRestricted ? { isRestricted: true } : {}),
        ...(options?.initialAst ? { initialAst: options.initialAst } : {}),
        ...(options?.icon !== undefined ? { icon: options.icon } : {}),
        ...(options?.cover !== undefined ? { cover: options.cover } : {}),
      });
    } catch (err: any) {
      if (!canUseOfflineFallback(ctx, err)) {
        throw err;
      }
      created = buildOfflineCreated();
    }
  }

  const resolvedIcon = created.icon !== undefined ? created.icon : options?.icon;
  const resolvedCover = created.cover !== undefined ? created.cover : options?.cover;
  const resolvedContentMd =
    created.contentMd ||
    options?.contentMd ||
    (options?.initialAst ? astToMarkdown(options.initialAst) : undefined);
  const resolvedContentAst = created.contentAst || options?.initialAst;

  const newNode: DocNodeWithAst = {
    id: created.id,
    parentId: created.parentId,
    workspaceId: created.workspaceId,
    title: created.title,
    treePath: created.treePath,
    rank: created.rank,
    ...(resolvedIcon !== undefined ? { icon: resolvedIcon } : {}),
    ...(resolvedCover !== undefined ? { cover: resolvedCover } : {}),
    ...(resolvedContentMd ? { contentMd: resolvedContentMd } : {}),
    ...(resolvedContentAst ? { contentAst: resolvedContentAst } : {}),
    isRestricted: created.isRestricted,
    isLocked: created.isLocked,
    lockedBy: created.lockedBy,
    ...(created.reviewAt !== undefined ? { reviewAt: created.reviewAt } : {}),
    children: [],
    createdAt: created.createdAt,
    updatedAt: created.updatedAt,
  };

  if (created.effectivePermission) {
    ctx.effectivePermissions[created.id] = normalizeDocPermission(created.effectivePermission);
  }

  if (
    (ctx.activeWorkspaceId || ctx.workspaces[0]?.id) !== wsId ||
    ctx.ops.findDoc(created.id)
  ) {
    return newNode;
  }
  if (!created.parentId) {
    ctx.tree = [...ctx.tree, newNode];
  } else {
    const parent = ctx.ops.findDoc(created.parentId);
    if (parent) {
      if (!parent.children) parent.children = [];
      parent.children.push(newNode);
      ctx.tree = [...ctx.tree];
    } else {
      await ctx.ops.refreshWorkspaceData(wsId);
      return newNode;
    }
  }

  notifyStore(ctx);
  return newNode;
}

export async function updateDocTitle(
  ctx: StoreContext,
  id: string,
  title: string,
): Promise<void> {
  const generation = ctx.sessionGeneration;
  const previous = ctx.titleUpdates.get(id) || Promise.resolve();
  const update = previous
    .catch(() => {})
    .then(async () => {
      if (generation !== ctx.sessionGeneration) throw new Error('账号已切换，请重新操作');
      let resultTitle = title;
      let resultUpdatedAt = new Date().toISOString();
      if (!ctx.isDemoMode) {
        try {
          const result = await apiClient.updateDocumentTitle(id, title);
          resultTitle = result.title;
          resultUpdatedAt = result.updatedAt;
        } catch (err) {
          if (!canUseOfflineFallback(ctx, err)) throw err;
        }
      }
      if (generation !== ctx.sessionGeneration) return;
      const node = ctx.ops.findDoc(id);
      if (node) {
        node.title = resultTitle;
        node.updatedAt = resultUpdatedAt;
        ctx.tree = [...ctx.tree];
        notifyStore(ctx);
      }
    });
  ctx.titleUpdates.set(id, update);
  try {
    await update;
  } finally {
    if (ctx.titleUpdates.get(id) === update) ctx.titleUpdates.delete(id);
  }
}

/** 仅同步本地视图树预览，不发冗余 REST 请求（用于远端 CRDT 元数据广播）。 */
export function applyRemoteDocMeta(
  ctx: StoreContext,
  id: string,
  meta: UpdateDocumentMetaDto & { title?: string },
): void {
  const node = ctx.ops.findDoc(id);
  if (!node) return;
  let changed = false;
  if (meta.title !== undefined && meta.title !== node.title) {
    node.title = meta.title;
    changed = true;
  }
  if (meta.icon !== undefined && meta.icon !== node.icon) {
    node.icon = meta.icon ?? null;
    changed = true;
  }
  if (meta.cover !== undefined && meta.cover !== node.cover) {
    node.cover = meta.cover ?? null;
    changed = true;
  }
  if (meta.reviewAt !== undefined && meta.reviewAt !== node.reviewAt) {
    node.reviewAt = meta.reviewAt ?? null;
    if (ctx.locks[id]) {
      ctx.locks[id].reviewAt = node.reviewAt;
    }
    changed = true;
  }
  if (changed) {
    node.updatedAt = new Date().toISOString();
    ctx.tree = [...ctx.tree];
    notifyStore(ctx);
  }
}

export function updateDocMeta(
  ctx: StoreContext,
  id: string,
  meta: UpdateDocumentMetaDto,
): void {
  const node = ctx.ops.findDoc(id);
  if (!node) return;

  const iconChanged = meta.icon !== undefined && meta.icon !== node.icon;
  const coverChanged = meta.cover !== undefined && meta.cover !== node.cover;
  const reviewAtChanged = meta.reviewAt !== undefined && meta.reviewAt !== node.reviewAt;
  if (!iconChanged && !coverChanged && !reviewAtChanged) return;

  const prevIcon = node.icon;
  const prevCover = node.cover;
  const prevReviewAt = node.reviewAt;
  const prevUpdatedAt = node.updatedAt;

  if (iconChanged) node.icon = meta.icon ?? null;
  if (coverChanged) node.cover = meta.cover ?? null;
  if (reviewAtChanged) {
    node.reviewAt = meta.reviewAt ?? null;
    if (ctx.locks[id]) {
      ctx.locks[id].reviewAt = node.reviewAt;
    }
  }
  node.updatedAt = new Date().toISOString();
  ctx.tree = [...ctx.tree];
  notifyStore(ctx);

  if (ctx.isDemoMode) return;

  apiClient.updateDocumentMeta(id, meta).catch((err) => {
    if (canUseOfflineFallback(ctx, err)) return;
    node.icon = prevIcon;
    node.cover = prevCover;
    node.reviewAt = prevReviewAt;
    if (ctx.locks[id]) {
      ctx.locks[id].reviewAt = prevReviewAt ?? null;
    }
    node.updatedAt = prevUpdatedAt;
    ctx.lastError = err instanceof Error ? err.message : '更新文档图标、封面或复审日期失败';
    ctx.tree = [...ctx.tree];
    notifyStore(ctx);
  });
}

export function getDocContentAst(ctx: StoreContext, id: string): Record<string, any> | undefined {
  const node = ctx.ops.findDoc(id) as DocNodeWithAst | null;
  return node?.contentAst;
}

export function updateDocContent(
  ctx: StoreContext,
  id: string,
  contentMd: string,
  contentAst?: Record<string, any>,
): void {
  const node = ctx.ops.findDoc(id) as DocNodeWithAst | null;
  if (node) {
    node.contentMd = contentMd;
    if (contentAst !== undefined) {
      node.contentAst = contentAst;
    }
    node.updatedAt = new Date().toISOString();
    ctx.tree = [...ctx.tree];
    notifyStore(ctx);
  }
}

export async function moveDoc(
  ctx: StoreContext,
  docId: string,
  targetParentId: string | null,
  prevDocId?: string | null,
  nextDocId?: string | null,
): Promise<void> {
  const node = ctx.ops.findDoc(docId);
  if (!node) throw new Error('文档不在当前目录中');

  if (ctx.isDemoMode) {
    const normPath = (raw: string | null | undefined, id: string) => {
      const base = (raw || `/${id}/`).trim();
      const lead = base.startsWith('/') ? base : `/${base}`;
      return lead.endsWith('/') ? lead : `${lead}/`;
    };
    const oldPath = normPath(node.treePath, docId);
    const parentNode = targetParentId ? ctx.ops.findDoc(targetParentId) : null;
    if (targetParentId && !parentNode) {
      throw new Error('目标父目录不存在');
    }
    if (targetParentId === docId) {
      throw new Error('不能将文档移动到自身下方');
    }
    if (parentNode) {
      const parentPath = normPath(parentNode.treePath, parentNode.id);
      if (parentPath.startsWith(oldPath)) {
        throw new Error('不能将文档移动到其子文档下方');
      }
    }
    const targetPath = parentNode ? normPath(parentNode.treePath, parentNode.id) : '/';
    const newPath = `${targetPath}${docId}/`;
    const updatePath = (item: ExtendedDocNode) => {
      const current = normPath(item.treePath, item.id);
      if (current.startsWith(oldPath)) {
        item.treePath = newPath + current.slice(oldPath.length);
      }
      item.children?.forEach(updatePath);
    };
    updatePath(node);
    const prevRank = prevDocId ? ctx.ops.findDoc(prevDocId)?.rank : undefined;
    const nextRank = nextDocId ? ctx.ops.findDoc(nextDocId)?.rank : undefined;
    removeDocFromTree(ctx.tree, docId);
    node.parentId = targetParentId;
    node.rank = generateRankBetween(prevRank, nextRank);
    node.updatedAt = new Date().toISOString();
    if (parentNode) {
      if (!parentNode.children) parentNode.children = [];
      parentNode.children.push(node);
    } else {
      ctx.tree.push(node);
    }
    ctx.tree = [...ctx.tree];
    notifyStore(ctx);
    return;
  }

  const moved = await apiClient.moveDocument(docId, {
    targetParentId,
    prevRank: prevDocId ? ctx.ops.findDoc(prevDocId)?.rank : undefined,
    nextRank: nextDocId ? ctx.ops.findDoc(nextDocId)?.rank : undefined,
  });
  if ((ctx.activeWorkspaceId || ctx.workspaces[0]?.id) !== moved.workspaceId) return;
  const currentNode = ctx.ops.findDoc(docId);
  if (!currentNode || (moved.parentId && !ctx.ops.findDoc(moved.parentId))) {
    await ctx.ops.refreshWorkspaceData(moved.workspaceId);
    return;
  }
  const oldPath = currentNode.treePath;
  const updatePath = (item: ExtendedDocNode) => {
    if (item.treePath.startsWith(oldPath)) {
      item.treePath = moved.treePath + item.treePath.slice(oldPath.length);
    }
    item.children?.forEach(updatePath);
  };
  updatePath(currentNode);

  removeDocFromTree(ctx.tree, docId);
  currentNode.parentId = moved.parentId;
  currentNode.rank = moved.rank;
  currentNode.isRestricted = Boolean(moved.isRestricted);
  if (moved.isLocked !== undefined) currentNode.isLocked = Boolean(moved.isLocked);
  currentNode.updatedAt = moved.updatedAt;
  if (moved.parentId) {
    const parent = ctx.ops.findDoc(moved.parentId)!;
    if (!parent.children) parent.children = [];
    parent.children.push(currentNode);
  } else {
    ctx.tree.push(currentNode);
  }

  ctx.tree = [...ctx.tree];
  notifyStore(ctx);
}

export async function deleteDoc(ctx: StoreContext, id: string): Promise<void> {
  const node = ctx.ops.findDoc(id);
  if (!node) throw new Error('文档不在当前目录中');
  try {
    const result = await apiClient.softDeleteDocument(id);
    if (!result.success) throw new Error('服务端未确认删除');
  } catch (err) {
    if (!canUseOfflineFallback(ctx, err)) throw err;
  }
  if (
    (ctx.activeWorkspaceId || ctx.workspaces[0]?.id) === node.workspaceId &&
    ctx.ops.findDoc(id)
  ) {
    ctx.trash = [
      ...ctx.trash,
      {
        id: node.id,
        workspaceId: node.workspaceId,
        title: node.title,
        parentId: node.parentId,
        treePath: node.treePath,
        deletedAt: new Date().toISOString(),
      },
    ];
    removeDocFromTree(ctx.tree, id);
    ctx.tree = [...ctx.tree];
    ctx.favorites = ctx.favorites.filter((f) => !f.treePath.startsWith(node.treePath));
    notifyStore(ctx);
  }
}

export function getTrash(ctx: StoreContext): TrashItem[] {
  return ctx.trash;
}

export async function loadTrash(ctx: StoreContext, wsId: string): Promise<TrashItem[]> {
  const generation = ctx.sessionGeneration;
  const list = await apiClient.getTrashList(wsId);
  if (generation !== ctx.sessionGeneration || ctx.activeWorkspaceId !== wsId) return [];
  ctx.trash = list.map((item) => ({
    id: item.id,
    workspaceId: item.workspaceId,
    title: item.title,
    parentId: item.parentId,
    treePath: item.treePath,
    deletedAt: item.updatedAt,
    effectivePermission: item.effectivePermission
      ? normalizeDocPermission(item.effectivePermission)
      : undefined,
  }));
  notifyStore(ctx);
  return ctx.trash;
}

export async function restoreTrash(ctx: StoreContext, id: string): Promise<void> {
  const generation = ctx.sessionGeneration;
  const restored = await apiClient.restoreDocument(id);
  if (generation !== ctx.sessionGeneration || ctx.activeWorkspaceId !== restored.workspaceId) return;
  ctx.trash = ctx.trash.filter((item) => item.id !== id);
  await ctx.ops.refreshWorkspaceData(restored.workspaceId);
  notifyStore(ctx);
}

export async function purgeTrash(ctx: StoreContext, id?: string): Promise<void> {
  const generation = ctx.sessionGeneration;
  if (id) {
    const target = ctx.trash.find((item) => item.id === id);
    const result = await apiClient.purgeDocument(id);
    if (!result.success) throw new Error('服务端未确认删除');
    if (generation !== ctx.sessionGeneration) return;
    ctx.trash = ctx.trash.filter(
      (item) => item.id !== id && (!target || !item.treePath.startsWith(target.treePath)),
    );
  } else {
    const wsId = ctx.activeWorkspaceId;
    if (!wsId) throw new Error('未选择工作空间');
    const result = await apiClient.emptyTrash(wsId);
    if (!result.success) throw new Error('服务端未确认清空');
    if (generation !== ctx.sessionGeneration || ctx.activeWorkspaceId !== wsId) return;
    ctx.trash = [];
  }
  notifyStore(ctx);
}

export function searchTreeDocs(
  ctx: StoreContext,
  query: string,
): { doc: ExtendedDocNode; matchedSnippet: string }[] {
  if (!query.trim()) return [];
  const q = query.toLowerCase();
  const results: { doc: ExtendedDocNode; matchedSnippet: string }[] = [];

  const walk = (nodes: ExtendedDocNode[]) => {
    for (const node of nodes) {
      let matchedSnippet = '';
      if (node.title.toLowerCase().includes(q)) {
        matchedSnippet = node.title;
      } else if (node.contentMd && node.contentMd.toLowerCase().includes(q)) {
        const idx = node.contentMd.toLowerCase().indexOf(q);
        const start = Math.max(0, idx - 20);
        const end = Math.min(node.contentMd.length, idx + 40);
        matchedSnippet = `...${node.contentMd.slice(start, end)}...`;
      }
      if (matchedSnippet) results.push({ doc: node, matchedSnippet });
      if (node.children) walk(node.children);
    }
  };
  walk(ctx.tree);
  return results;
}
