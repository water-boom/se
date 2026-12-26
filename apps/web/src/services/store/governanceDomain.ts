import {
  AclItemDto,
  CommentDto,
  DocPermission,
  DocumentVersionDetail,
  SharePermission,
  UserRole,
  normalizeDocPermission,
} from '@syncnote/shared';
import { apiClient, ApiRequestError } from '../apiClient';
import type { DocShareItem, LockState } from './models';
import {
  canUseOfflineFallback,
  getActiveWorkspaceFromCtx,
  notifyStore,
  type StoreContext,
} from './storeContext';

export function setDocEffectivePermission(
  ctx: StoreContext,
  docId: string,
  permission: string | DocPermission,
): void {
  const normalized = normalizeDocPermission(permission);
  if (ctx.effectivePermissions[docId] !== normalized) {
    ctx.effectivePermissions[docId] = normalized;
    notifyStore(ctx);
  }
}

export function getDocEffectivePermission(ctx: StoreContext, docId: string): DocPermission {
  if (docId && ctx.effectivePermissions[docId]) {
    return ctx.effectivePermissions[docId];
  }
  const trashed = docId ? ctx.trash.find((item) => item.id === docId) : undefined;
  if (trashed?.effectivePermission) {
    return trashed.effectivePermission;
  }
  const role = getActiveWorkspaceFromCtx(ctx)?.role;
  if (role === UserRole.OWNER) return DocPermission.OWNER;
  if (role === UserRole.ADMIN) return DocPermission.ADMIN;
  if (role === UserRole.VIEWER) return DocPermission.READ;
  return DocPermission.EDIT;
}

export function getDocumentAcls(
  docId: string,
): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> {
  return apiClient.getDocumentAcls(docId);
}

export async function setDocumentAcls(
  ctx: StoreContext,
  docId: string,
  isRestricted: boolean,
  whitelist: Array<{ userId: string; permission: 'READ' | 'EDIT' }>,
): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> {
  const res = await apiClient.setDocumentAcls(docId, { isRestricted, whitelist });
  const node = ctx.ops.findDoc(docId);
  if (node) {
    node.isRestricted = res.isRestricted;
    node.updatedAt = new Date().toISOString();
    ctx.tree = [...ctx.tree];
    notifyStore(ctx);
  }
  return res;
}

/** 切换受限访问状态时先拉取已有白名单，避免清空已授权成员列表。 */
export async function toggleRestricted(ctx: StoreContext, id: string): Promise<void> {
  const node = ctx.ops.findDoc(id);
  if (!node) return;
  const desired = !node.isRestricted;

  let preservedWhitelist: Array<{ userId: string; permission: 'READ' | 'EDIT' }> = [];
  try {
    const current = await apiClient.getDocumentAcls(id);
    preservedWhitelist = (current.whitelist || []).map((entry) => ({
      userId: entry.userId,
      permission: entry.permission,
    }));
  } catch (err) {
    if (err instanceof ApiRequestError || !canUseOfflineFallback(ctx, err)) {
      throw err;
    }
  }

  try {
    const result = await apiClient.setDocumentAcls(id, {
      isRestricted: desired,
      whitelist: preservedWhitelist,
    });
    node.isRestricted = result.isRestricted;
  } catch (error) {
    if (!canUseOfflineFallback(ctx, error)) throw error;
    node.isRestricted = desired;
  }
  node.updatedAt = new Date().toISOString();
  ctx.tree = [...ctx.tree];
  notifyStore(ctx);
}

export function applyLockEvent(
  ctx: StoreContext,
  docId: string,
  event: {
    type: string;
    lockedBy?: string;
    username?: string;
    lockedAt?: string;
    lockReason?: string | null;
    reviewAt?: string | null;
  },
): void {
  const locked = event.type === 'DOC_LOCKED';
  const node = ctx.ops.findDoc(docId);
  const resolvedReviewAt =
    event.reviewAt !== undefined
      ? event.reviewAt
      : (ctx.locks[docId]?.reviewAt ?? node?.reviewAt ?? null);
  ctx.locks[docId] = {
    docId,
    isLocked: locked,
    lockedBy: locked ? event.lockedBy || null : null,
    lockedByName: locked ? event.username || '其他成员' : null,
    lockedAt: locked ? event.lockedAt || new Date().toISOString() : null,
    lockReason: locked ? event.lockReason ?? null : null,
    reviewAt: resolvedReviewAt,
  };
  if (node) {
    node.isLocked = locked;
    node.lockedBy = ctx.locks[docId].lockedBy;
    node.lockedAt = ctx.locks[docId].lockedAt;
    node.lockReason = ctx.locks[docId].lockReason;
    if (event.reviewAt !== undefined) {
      node.reviewAt = event.reviewAt;
    }
    ctx.tree = [...ctx.tree];
  }
  notifyStore(ctx);
}

export function getLockState(ctx: StoreContext, docId: string): LockState {
  if (!ctx.locks[docId]) {
    const doc = ctx.ops.findDoc(docId);
    ctx.locks[docId] = {
      docId,
      isLocked: doc?.isLocked || false,
      lockedBy: doc?.lockedBy || null,
      lockedByName: doc?.isLocked ? '协作者' : null,
      lockedAt: doc?.lockedAt ?? null,
      lockReason: doc?.lockReason ?? null,
      reviewAt: doc?.reviewAt ?? null,
    };
  }
  return ctx.locks[docId];
}

export async function acquireLock(
  ctx: StoreContext,
  docId: string,
  _userId?: string,
  userName?: string,
  reason?: string,
  reviewAt?: string | null,
): Promise<void> {
  const node = ctx.ops.findDoc(docId);
  if (ctx.isDemoMode) {
    const resolvedLockedBy = _userId || 'user-demo';
    const lockedAt = new Date().toISOString();
    const resolvedReviewAt =
      reviewAt !== undefined
        ? reviewAt
        : (ctx.locks[docId]?.reviewAt ?? node?.reviewAt ?? null);
    ctx.locks[docId] = {
      docId,
      isLocked: true,
      lockedBy: resolvedLockedBy,
      lockedByName: userName || '体验用户',
      lockedAt,
      lockReason: reason ?? null,
      reviewAt: resolvedReviewAt,
    };
    if (node) {
      node.isLocked = true;
      node.lockedBy = resolvedLockedBy;
      node.lockedAt = lockedAt;
      node.lockReason = reason ?? null;
      if (reviewAt !== undefined) {
        node.reviewAt = resolvedReviewAt;
      }
      ctx.tree = [...ctx.tree];
    }
    notifyStore(ctx);
    return;
  }

  const res =
    reviewAt !== undefined
      ? await apiClient.acquireLock(docId, reason, reviewAt)
      : await apiClient.acquireLock(docId, reason);
  if (!res.isLocked || !res.lockedBy) {
    throw new Error('服务端未确认定稿锁定状态');
  }
  const resolvedReviewAt =
    res.reviewAt !== undefined
      ? res.reviewAt
      : reviewAt !== undefined
        ? reviewAt
        : (ctx.locks[docId]?.reviewAt ?? node?.reviewAt ?? null);
  ctx.locks[docId] = {
    docId,
    isLocked: true,
    lockedBy: res.lockedBy,
    lockedByName:
      res.lockedByName || userName || apiClient.getCurrentUser()?.username || '当前用户',
    lockedAt: res.lockedAt || new Date().toISOString(),
    lockReason: res.lockReason ?? reason ?? null,
    reviewAt: resolvedReviewAt,
  };
  if (node) {
    node.isLocked = true;
    node.lockedBy = res.lockedBy;
    node.lockedAt = ctx.locks[docId].lockedAt;
    node.lockReason = ctx.locks[docId].lockReason;
    if (res.reviewAt !== undefined || reviewAt !== undefined) {
      node.reviewAt = resolvedReviewAt;
    }
    ctx.tree = [...ctx.tree];
  }
  notifyStore(ctx);
}

export async function releaseLock(ctx: StoreContext, docId: string): Promise<void> {
  const node = ctx.ops.findDoc(docId);
  const preservedReviewAt = ctx.locks[docId]?.reviewAt ?? node?.reviewAt ?? null;
  if (ctx.isDemoMode) {
    ctx.locks[docId] = {
      docId,
      isLocked: false,
      lockedBy: null,
      lockedByName: null,
      lockedAt: null,
      lockReason: null,
      reviewAt: preservedReviewAt,
    };
    if (node) {
      node.isLocked = false;
      node.lockedBy = null;
      node.lockedAt = null;
      node.lockReason = null;
      ctx.tree = [...ctx.tree];
    }
    notifyStore(ctx);
    return;
  }

  const res = await apiClient.releaseLock(docId);
  if (!res.success) throw new Error('服务端未确认解除定稿锁定');
  ctx.locks[docId] = {
    docId,
    isLocked: false,
    lockedBy: null,
    lockedByName: null,
    lockedAt: null,
    lockReason: null,
    reviewAt: preservedReviewAt,
  };
  if (node) {
    node.isLocked = false;
    node.lockedBy = null;
    node.lockedAt = null;
    node.lockReason = null;
    ctx.tree = [...ctx.tree];
  }
  notifyStore(ctx);
}

export function getVersions(ctx: StoreContext, docId: string): DocumentVersionDetail[] {
  return ctx.versions[docId] || [];
}

export async function loadVersions(
  ctx: StoreContext,
  docId: string,
): Promise<DocumentVersionDetail[]> {
  const generation = ctx.sessionGeneration;
  const previous = ctx.versions[docId];
  try {
    const summaries = await apiClient.getVersions(docId);
    if (generation !== ctx.sessionGeneration || previous !== ctx.versions[docId]) {
      return ctx.versions[docId] || [];
    }
    const existingMap = new Map((ctx.versions[docId] || []).map((v) => [v.id, v]));
    const details = summaries.map((summary) => ({
      ...summary,
      contentAst: existingMap.get(summary.id)?.contentAst || {},
      contentMd: existingMap.get(summary.id)?.contentMd || '',
    }));
    ctx.versions[docId] = details;
    notifyStore(ctx);
    return details;
  } catch (err) {
    if (canUseOfflineFallback(ctx, err)) {
      return ctx.versions[docId] || [];
    }
    throw err;
  }
}

export async function loadVersionDetail(
  ctx: StoreContext,
  docId: string,
  versionId: string,
): Promise<DocumentVersionDetail> {
  const localMatch = (ctx.versions[docId] || []).find((v) => v.id === versionId);
  try {
    return await apiClient.getVersionDetail(docId, versionId);
  } catch (err) {
    if (localMatch && canUseOfflineFallback(ctx, err)) {
      return localMatch;
    }
    throw err;
  }
}

export function registerDocumentSaveBarrier(
  ctx: StoreContext,
  docId: string,
  waitForSave: () => Promise<void>,
): () => void {
  ctx.documentSaveBarriers.set(docId, waitForSave);
  return () => {
    if (ctx.documentSaveBarriers.get(docId) === waitForSave) {
      ctx.documentSaveBarriers.delete(docId);
    }
  };
}

export async function createVersion(
  ctx: StoreContext,
  docId: string,
  changeNote: string,
): Promise<DocumentVersionDetail> {
  const generation = ctx.sessionGeneration;
  await ctx.documentSaveBarriers.get(docId)?.();
  if (generation !== ctx.sessionGeneration) throw new Error('会话已切换，请重新打开文稿。');
  let item: DocumentVersionDetail;
  try {
    const summary = await apiClient.createVersion(docId, changeNote);
    item = { ...summary, contentAst: {}, contentMd: '' };
  } catch (err) {
    if (canUseOfflineFallback(ctx, err)) {
      const list = ctx.versions[docId] || [];
      const maxNum = list.reduce((acc, v) => Math.max(acc, v.versionNum), 0);
      const user = apiClient.getCurrentUser();
      const doc = ctx.ops.findDoc(docId);
      item = {
        id: `ver-local-${Date.now()}`,
        docId,
        versionNum: maxNum + 1,
        title: doc?.title || '无标题文稿',
        changeNote,
        authorId: user?.id || 'user-current',
        authorName: user?.username || '体验用户',
        createdAt: new Date().toISOString(),
        contentAst: {},
        contentMd: doc?.contentMd || '',
      };
    } else {
      throw err;
    }
  }
  if (generation === ctx.sessionGeneration) {
    ctx.versions[docId] = [item, ...(ctx.versions[docId] || [])];
    notifyStore(ctx);
  }
  return item;
}

export async function restoreVersion(
  ctx: StoreContext,
  docId: string,
  versionId: string,
): Promise<{ newVersion: number }> {
  try {
    return await apiClient.restoreVersion(docId, versionId);
  } catch (err) {
    if (canUseOfflineFallback(ctx, err)) {
      const list = ctx.versions[docId] || [];
      const target = list.find((v) => v.id === versionId);
      if (!target) throw err;
      const maxNum = list.reduce((acc, v) => Math.max(acc, v.versionNum), 0);
      const user = apiClient.getCurrentUser();
      const doc = ctx.ops.findDoc(docId);
      const restoredItem: DocumentVersionDetail = {
        id: `ver-local-${Date.now()}`,
        docId,
        versionNum: maxNum + 1,
        title: target.title || doc?.title || '无标题文稿',
        changeNote: `恢复至 V${target.versionNum}（${target.changeNote || '里程碑快照'}）`,
        authorId: user?.id || 'user-current',
        authorName: user?.username || '体验用户',
        createdAt: new Date().toISOString(),
        contentAst: target.contentAst || {},
        contentMd: target.contentMd || '',
      };
      if (doc && typeof target.contentMd === 'string') {
        doc.contentMd = target.contentMd;
        doc.updatedAt = new Date().toISOString();
        ctx.tree = [...ctx.tree];
      }
      ctx.versions[docId] = [restoredItem, ...list];
      notifyStore(ctx);
      return { newVersion: restoredItem.versionNum };
    }
    throw err;
  }
}

export function getComments(ctx: StoreContext, docId: string): CommentDto[] {
  return ctx.comments[docId] || [];
}

export async function loadComments(
  ctx: StoreContext,
  docId: string,
  options?: { reportFailures?: boolean },
): Promise<CommentDto[]> {
  const generation = ctx.sessionGeneration;
  const previous = ctx.comments[docId];
  try {
    const list = await apiClient.getComments(docId);
    if (generation !== ctx.sessionGeneration || previous !== ctx.comments[docId]) {
      return ctx.comments[docId] || [];
    }
    ctx.comments[docId] = list;
    notifyStore(ctx);
    return list;
  } catch (err) {
    if (!canUseOfflineFallback(ctx, err)) {
      if (options?.reportFailures) throw err;
      ctx.lastError = err instanceof Error ? err.message : '加载评论失败';
    }
    return ctx.comments[docId] || [];
  }
}

function buildLocalComment(
  docId: string,
  content: string,
  options: {
    parentId?: string | null;
    anchorMarkId?: string | null;
    defaultUserId: string;
    defaultUserName: string;
  },
): CommentDto {
  const user = apiClient.getCurrentUser();
  const now = new Date().toISOString();
  const prefix = options.parentId ? 'local-reply' : 'local-comment';
  return {
    id:
      options.anchorMarkId ||
      `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    docId,
    parentId: options.parentId ?? null,
    anchorMarkId: options.anchorMarkId ?? null,
    content,
    isResolved: false,
    authorId: user?.id || options.defaultUserId,
    authorName: user?.username || options.defaultUserName,
    authorAvatar: user?.avatarUrl ?? null,
    replies: [],
    createdAt: now,
    updatedAt: now,
  };
}

export async function addComment(
  ctx: StoreContext,
  docId: string,
  content: string,
  anchorMarkId?: string | null,
): Promise<CommentDto> {
  const generation = ctx.sessionGeneration;
  let comment: CommentDto;
  if (ctx.isDemoMode) {
    comment = buildLocalComment(docId, content, {
      anchorMarkId,
      defaultUserId: 'user-demo',
      defaultUserName: '体验用户',
    });
  } else {
    try {
      comment = await apiClient.createComment(docId, content, undefined, anchorMarkId);
    } catch (err: any) {
      if (canUseOfflineFallback(ctx, err)) {
        comment = buildLocalComment(docId, content, {
          anchorMarkId,
          defaultUserId: 'local-user',
          defaultUserName: '本地用户',
        });
      } else {
        throw err;
      }
    }
  }
  if (generation === ctx.sessionGeneration) {
    const current = ctx.comments[docId] || [];
    // A successful list refresh can already contain this confirmed instance
    // and newer reply/status fields while its POST response is still in flight.
    const known = current.find((item) => item.id === comment.id);
    if (known) return known;
    ctx.comments[docId] = [...current, comment];
    notifyStore(ctx);
  }
  return comment;
}

export async function addReply(
  ctx: StoreContext,
  docId: string,
  parentId: string,
  content: string,
): Promise<CommentDto> {
  const generation = ctx.sessionGeneration;
  let reply: CommentDto;
  if (ctx.isDemoMode) {
    reply = buildLocalComment(docId, content, {
      parentId,
      defaultUserId: 'user-demo',
      defaultUserName: '体验用户',
    });
  } else {
    try {
      reply = await apiClient.createComment(docId, content, parentId);
    } catch (err: any) {
      if (canUseOfflineFallback(ctx, err)) {
        reply = buildLocalComment(docId, content, {
          parentId,
          defaultUserId: 'local-user',
          defaultUserName: '本地用户',
        });
      } else {
        throw err;
      }
    }
  }
  if (generation === ctx.sessionGeneration) {
    const current = ctx.comments[docId] || [];
    const parent = current.find((item) => item.id === parentId);
    if (!parent) return reply;
    const known = parent.replies?.find((item) => item.id === reply.id);
    if (known) return known;
    ctx.comments[docId] = current.map((item) =>
      item === parent ? { ...parent, replies: [...(parent.replies || []), reply] } : item,
    );
    notifyStore(ctx);
  }
  return reply;
}

export async function toggleResolveComment(
  ctx: StoreContext,
  docId: string,
  commentId: string,
): Promise<void> {
  const comment = (ctx.comments[docId] || []).find((item) => item.id === commentId);
  if (!comment) throw new Error('评论不存在，请刷新后重试');
  const generation = ctx.sessionGeneration;
  let nextResolved = !comment.isResolved;
  let nextUpdatedAt = new Date().toISOString();
  if (!ctx.isDemoMode && !commentId.startsWith('local-comment-')) {
    try {
      const updated = await apiClient.resolveComment(commentId, nextResolved);
      nextResolved = updated.isResolved;
      nextUpdatedAt = updated.updatedAt;
    } catch (err: any) {
      if (!canUseOfflineFallback(ctx, err)) throw err;
    }
  }
  if (generation === ctx.sessionGeneration) {
    comment.isResolved = nextResolved;
    comment.updatedAt = nextUpdatedAt;
    ctx.comments[docId] = [...(ctx.comments[docId] || [])];
    notifyStore(ctx);
  }
}

export async function deleteComment(
  ctx: StoreContext,
  docId: string,
  commentId: string,
): Promise<void> {
  const generation = ctx.sessionGeneration;
  if (!ctx.isDemoMode && !commentId.startsWith('local-comment-')) {
    try {
      const result = await apiClient.deleteComment(commentId);
      if (!result.success) throw new Error('服务端未确认删除');
    } catch (err: any) {
      if (!canUseOfflineFallback(ctx, err)) throw err;
    }
  }
  if (generation === ctx.sessionGeneration) {
    ctx.comments[docId] = (ctx.comments[docId] || []).filter((item) => item.id !== commentId);
    notifyStore(ctx);
  }
}

export function getShares(ctx: StoreContext, docId: string): DocShareItem[] {
  return ctx.shares[docId] || [];
}

export async function loadShares(ctx: StoreContext, docId: string): Promise<DocShareItem[]> {
  const list = await apiClient.getShares(docId);
  if (list && Array.isArray(list)) {
    ctx.shares[docId] = list.map((s) => ({
      id: s.id,
      docId: s.docId,
      shareToken: s.shareToken,
      permission: s.permission,
      allowExport: s.allowExport,
      disableCopy: s.disableCopy,
      includeChildren: s.includeChildren,
      hasPassword: s.hasPassword,
      expiresAt: s.expiresAt,
      createdAt: s.createdAt,
    }));
    notifyStore(ctx);
    return ctx.shares[docId];
  }
  return ctx.shares[docId] || [];
}

export async function createShare(
  ctx: StoreContext,
  docId: string,
  permission: SharePermission,
  allowExportOrPassword?: boolean | string,
  passwordOrExpires?: string | number | null,
  expiresInDays?: number | null,
  disableCopy?: boolean,
  includeChildren?: boolean,
): Promise<DocShareItem> {
  let allowExport = false;
  let password: string | undefined;
  let expiresDays: number | null = null;

  if (typeof allowExportOrPassword === 'boolean') {
    allowExport = allowExportOrPassword;
    if (typeof passwordOrExpires === 'string') password = passwordOrExpires;
    if (typeof expiresInDays === 'number') expiresDays = expiresInDays;
  } else if (typeof allowExportOrPassword === 'string') {
    password = allowExportOrPassword;
  }

  const generation = ctx.sessionGeneration;
  const result = await apiClient.createShare(docId, {
    permission,
    password,
    expiresInDays: expiresDays,
    allowExport,
    ...(disableCopy !== undefined ? { disableCopy } : {}),
    ...(includeChildren !== undefined ? { includeChildren } : {}),
  });
  const item: DocShareItem = { ...result };
  if (generation === ctx.sessionGeneration) {
    ctx.shares[docId] = [...(ctx.shares[docId] || []), item];
    notifyStore(ctx);
  }
  return item;
}

export async function revokeShare(
  ctx: StoreContext,
  docIdOrShareId: string,
  shareId?: string,
): Promise<void> {
  const targetShareId = shareId || docIdOrShareId;
  const generation = ctx.sessionGeneration;
  const result = await apiClient.deleteShare(targetShareId);
  if (!result.success) throw new Error('服务端未确认撤销分享');
  if (generation !== ctx.sessionGeneration) return;
  for (const docId of Object.keys(ctx.shares)) {
    ctx.shares[docId] = ctx.shares[docId].filter((s) => s.id !== targetShareId);
  }
  notifyStore(ctx);
}
