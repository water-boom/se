import type { FavoriteItemDto } from '@syncnote/shared';
import { apiClient, ApiRequestError } from '../apiClient';
import type { ExtendedDocNode, TagItem } from './models';
import {
  canUseOfflineFallback,
  notifyStore,
  type StoreContext,
} from './storeContext';

export function getFavorites(ctx: StoreContext): ExtendedDocNode[] {
  return ctx.favorites;
}

export async function toggleFavorite(ctx: StoreContext, docId: string): Promise<void> {
  const doc = ctx.ops.findDoc(docId);
  if (!doc) throw new Error('文档不在当前目录中');

  const exists = ctx.favorites.some((f) => f.id === docId);
  const generation = ctx.sessionGeneration;
  if (exists) {
    try {
      const result = await apiClient.removeFavorite(docId);
      if (!result.success) throw new Error('服务端未确认取消收藏');
    } catch (e: any) {
      if (!canUseOfflineFallback(ctx, e)) throw e;
    }
    if (generation !== ctx.sessionGeneration || ctx.activeWorkspaceId !== doc.workspaceId) return;
    ctx.favorites = ctx.favorites.filter((f) => f.id !== docId);
    ctx.favoriteItems.delete(docId);
    doc.isFavorite = false;
  } else {
    let item: FavoriteItemDto | undefined;
    try {
      item = await apiClient.addFavorite(docId);
    } catch (e: any) {
      if (!canUseOfflineFallback(ctx, e)) throw e;
    }
    if (generation !== ctx.sessionGeneration || ctx.activeWorkspaceId !== doc.workspaceId) return;
    if (item) ctx.favoriteItems.set(docId, item);
    ctx.favorites = [...ctx.favorites, doc];
    doc.isFavorite = true;
  }
  ctx.tree = [...ctx.tree];
  notifyStore(ctx);
}

export async function moveFavorite(
  ctx: StoreContext,
  docId: string,
  targetId: string,
  after: boolean,
): Promise<void> {
  if (docId === targetId) return;
  const doc = ctx.favorites.find((item) => item.id === docId);
  if (!doc) return;
  const workspaceId = ctx.activeWorkspaceId;
  const generation = ctx.sessionGeneration;
  const next = ctx.favorites.filter((item) => item.id !== docId);
  const target = next.findIndex((item) => item.id === targetId);
  if (target < 0) return;
  const index = target + (after ? 1 : 0);
  const row = ctx.favoriteItems.get(docId);
  const prevRank = ctx.favoriteItems.get(next[index - 1]?.id)?.rank;
  const nextRank = ctx.favoriteItems.get(next[index]?.id)?.rank;
  const saved =
    !ctx.isDemoMode && workspaceId && row
      ? await apiClient.reorderFavorites(workspaceId, {
          favoriteId: row.id,
          prevRank,
          nextRank,
        })
      : undefined;
  if (!ctx.isDemoMode && !saved) throw new Error('收藏顺序未加载，请刷新后重试');
  if (generation !== ctx.sessionGeneration || workspaceId !== ctx.activeWorkspaceId) return;
  if (saved) ctx.favoriteItems.set(docId, saved);
  next.splice(index, 0, doc);
  ctx.favorites = next;
  notifyStore(ctx);
}

export async function saveWorkspaceTag(
  ctx: StoreContext,
  name: string,
  color: string,
  id?: string,
): Promise<void> {
  const workspaceId = ctx.activeWorkspaceId;
  if (!workspaceId) return;
  if (ctx.isDemoMode) {
    const existing = ctx.tags.find((item) => item.id === id);
    if (existing) {
      Object.assign(existing, { name, color });
      ctx.tags = [...ctx.tags];
    } else {
      ctx.ops.createTag(name, color);
    }
    notifyStore(ctx);
    return;
  }
  const generation = ctx.sessionGeneration;
  const saved = id
    ? await apiClient.updateTag(id, name, color)
    : await apiClient.createTag(workspaceId, name, color);
  if (generation !== ctx.sessionGeneration || workspaceId !== ctx.activeWorkspaceId) return;
  const existing = ctx.tags.find((item) => item.id === saved.id);
  if (existing) {
    Object.assign(existing, saved);
    ctx.tags = [...ctx.tags];
  } else {
    ctx.tags = [...ctx.tags, saved];
  }
  notifyStore(ctx);
}

export async function removeWorkspaceTag(ctx: StoreContext, id: string): Promise<void> {
  const workspaceId = ctx.activeWorkspaceId;
  const generation = ctx.sessionGeneration;
  if (!ctx.isDemoMode) await apiClient.deleteTag(id);
  if (generation !== ctx.sessionGeneration || workspaceId !== ctx.activeWorkspaceId) return;
  ctx.tags = ctx.tags.filter((item) => item.id !== id);
  for (const doc of ctx.ops.getAllDocs()) {
    doc.tags = doc.tags?.filter((tag) => tag !== id);
  }
  ctx.tree = [...ctx.tree];
  notifyStore(ctx);
}

export function getTags(ctx: StoreContext): TagItem[] {
  return ctx.tags;
}

export function createTag(ctx: StoreContext, name: string, color: string): TagItem {
  const newTag: TagItem = {
    id: `tag-${Date.now()}`,
    name,
    color,
  };
  ctx.tags = [...ctx.tags, newTag];
  notifyStore(ctx);

  if (ctx.activeWorkspaceId && !ctx.isDemoMode) {
    apiClient
      .createTag(ctx.activeWorkspaceId, name, color)
      .then((res) => {
        newTag.id = res.id;
        ctx.tags = [...ctx.tags];
        notifyStore(ctx);
      })
      .catch((err) => {
        if (canUseOfflineFallback(ctx, err)) return;
        ctx.tags = ctx.tags.filter((t) => t.id !== newTag.id);
        ctx.lastError = err instanceof Error ? err.message : '创建标签失败';
        notifyStore(ctx);
      });
  }
  return newTag;
}

export async function createDocumentTag(
  ctx: StoreContext,
  docId: string,
  name: string,
  color: string,
): Promise<void> {
  const workspaceId = ctx.activeWorkspaceId;
  const generation = ctx.sessionGeneration;
  if (!workspaceId || !apiClient.getToken() || ctx.isDemoMode) {
    const localTag = ctx.tags.find((tag) => tag.name === name) ?? ctx.ops.createTag(name, color);
    ctx.ops.attachTag(docId, localTag.id);
    return;
  }

  let tag = ctx.tags.find((item) => item.name === name);
  if (!tag) {
    try {
      tag = await apiClient.createTag(workspaceId, name, color);
    } catch (error) {
      if (!(error instanceof ApiRequestError) || error.status !== 409) throw error;
      tag = (await apiClient.getTags(workspaceId)).find((item) => item.name === name);
      if (!tag) throw error;
    }
  }
  if (ctx.sessionGeneration !== generation || ctx.activeWorkspaceId !== workspaceId) return;
  const createdTag = tag;
  if (!ctx.tags.some((item) => item.id === createdTag.id)) {
    ctx.tags = [...ctx.tags, createdTag];
    notifyStore(ctx);
  }
  await apiClient.attachTag(docId, createdTag.id);
  if (ctx.sessionGeneration !== generation || ctx.activeWorkspaceId !== workspaceId) return;
  const doc = ctx.ops.findDoc(docId);
  if (doc && !doc.tags?.includes(createdTag.id)) {
    doc.tags = [...(doc.tags ?? []), createdTag.id];
    ctx.tree = [...ctx.tree];
    notifyStore(ctx);
  }
}

export function deleteTag(ctx: StoreContext, id: string): void {
  const snapshot = [...ctx.tags];
  ctx.tags = ctx.tags.filter((t) => t.id !== id);
  notifyStore(ctx);
  if (ctx.isDemoMode) return;
  apiClient.deleteTag(id).catch((err) => {
    if (canUseOfflineFallback(ctx, err)) return;
    ctx.tags = snapshot;
    ctx.lastError = err instanceof Error ? err.message : '删除标签失败';
    notifyStore(ctx);
  });
}

export function attachTag(ctx: StoreContext, docId: string, tagId: string): void {
  const doc = ctx.ops.findDoc(docId);
  const prevTags = doc?.tags ? [...doc.tags] : undefined;
  if (doc) {
    if (!doc.tags) doc.tags = [];
    if (!doc.tags.includes(tagId)) doc.tags.push(tagId);
    ctx.tree = [...ctx.tree];
    notifyStore(ctx);
  }
  if (ctx.isDemoMode) return;
  apiClient.attachTag(docId, tagId).catch((err) => {
    if (canUseOfflineFallback(ctx, err)) return;
    if (doc) {
      doc.tags = prevTags || [];
      ctx.tree = [...ctx.tree];
    }
    ctx.lastError = err instanceof Error ? err.message : '绑定标签失败';
    notifyStore(ctx);
  });
}

export function detachTag(ctx: StoreContext, docId: string, tagId: string): void {
  const doc = ctx.ops.findDoc(docId);
  const prevTags = doc?.tags ? [...doc.tags] : undefined;
  if (doc && doc.tags) {
    doc.tags = doc.tags.filter((t) => t !== tagId);
    ctx.tree = [...ctx.tree];
    notifyStore(ctx);
  }
  if (ctx.isDemoMode) return;
  apiClient.detachTag(docId, tagId).catch((err) => {
    if (canUseOfflineFallback(ctx, err)) return;
    if (doc) {
      doc.tags = prevTags || [];
      ctx.tree = [...ctx.tree];
    }
    ctx.lastError = err instanceof Error ? err.message : '移除标签失败';
    notifyStore(ctx);
  });
}
