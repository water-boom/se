import { DocPermission, SharePermission, UserRole } from './types.js';

export interface PolicyDocumentNode {
  id: string;
  workspaceId: string;
  parentId?: string | null;
  treePath?: string | null;
  isDeleted?: boolean;
  isRestricted?: boolean;
  createdBy?: string | null;
}

export interface PolicyAclEntry {
  docId: string;
  userId?: string;
  permission: string;
}

export interface PolicyShareContext {
  docId: string;
  rootDocId?: string;
  includeChildren?: boolean;
  workspaceId?: string;
  permission: string;
  shareToken?: string;
  allowExport?: boolean;
  expiresAt?: Date | string | number | null;
  exp?: number;
}

export interface ResolveDocumentAccessInput {
  doc: PolicyDocumentNode | null | undefined;
  ancestors?: PolicyDocumentNode[];
  workspaceMember?: { role: string } | null;
  aclEntries?: PolicyAclEntry[];
  userId?: string | null;
  share?: PolicyShareContext | null;
  options?: {
    includeDeleted?: boolean;
    nowMs?: number;
  };
}

export interface ResolvedDocumentAccess {
  permission: DocPermission;
  isShareAccess: boolean;
  sharePermission: SharePermission | null;
  allowExport: boolean;
  isRestrictedChain: boolean;
  nearestRestrictedId: string | null;
}

const NONE_RESULT: ResolvedDocumentAccess = {
  permission: DocPermission.NONE,
  isShareAccess: false,
  sharePermission: null,
  allowExport: false,
  isRestrictedChain: false,
  nearestRestrictedId: null,
};

/** Parse materialized treePath into ordered document IDs ending with docId. */
export function parseTreePathIds(
  treePath: string | null | undefined,
  docId: string,
): string[] {
  const ids = treePath ? treePath.split('/').filter(Boolean) : [];
  if (docId && !ids.includes(docId)) {
    ids.push(docId);
  }
  return ids;
}

/** Normalize raw persisted ACL/role strings into DocPermission. */
export function normalizeDocPermission(
  raw: string | null | undefined,
): DocPermission {
  const upper = (raw || '').toUpperCase();
  if (upper === DocPermission.OWNER) return DocPermission.OWNER;
  if (upper === DocPermission.ADMIN) return DocPermission.ADMIN;
  if (upper === DocPermission.EDIT) return DocPermission.EDIT;
  if (upper === DocPermission.READ) return DocPermission.READ;
  return DocPermission.NONE;
}

/** Canonical 3-layer document authorization resolver shared across REST and Collab. */
export function resolveDocumentAccess(
  input: ResolveDocumentAccessInput,
): ResolvedDocumentAccess {
  const { doc, workspaceMember, userId, share, options } = input;
  if (!doc) return NONE_RESULT;
  if (doc.isDeleted && !options?.includeDeleted) return NONE_RESULT;

  const nowMs = options?.nowMs ?? Date.now();
  const pathIds = parseTreePathIds(doc.treePath, doc.id);
  const reversePathIds = [...pathIds].reverse();

  const restrictedMap = new Map<string, PolicyDocumentNode>();
  for (const ancestor of input.ancestors || []) {
    if (ancestor.isRestricted) {
      restrictedMap.set(ancestor.id, ancestor);
    }
  }
  if (doc.isRestricted) {
    restrictedMap.set(doc.id, doc);
  }

  const nearestRestrictedId =
    reversePathIds.find((id) => restrictedMap.has(id)) ?? null;
  const isRestrictedChain = nearestRestrictedId !== null;

  // Public share links are strictly blocked on deleted or restricted documents/subtrees.
  if (share) {
    const hasDeletedAncestor = (input.ancestors || []).some(
      (ancestor) => ancestor.isDeleted === true,
    );
    if (doc.isDeleted || isRestrictedChain || hasDeletedAncestor) {
      return NONE_RESULT;
    }
    if (share.workspaceId && share.workspaceId !== doc.workspaceId) {
      return NONE_RESULT;
    }
    const shareRootDocId = share.rootDocId || share.docId;
    if (share.includeChildren === true) {
      if (!pathIds.includes(shareRootDocId)) return NONE_RESULT;
    } else if (shareRootDocId !== doc.id) {
      return NONE_RESULT;
    }
    if (share.expiresAt !== undefined && share.expiresAt !== null) {
      const expiresMs =
        typeof share.expiresAt === 'number'
          ? share.expiresAt
          : new Date(share.expiresAt).getTime();
      if (Number.isNaN(expiresMs) || expiresMs <= nowMs) return NONE_RESULT;
    }
    if (share.exp !== undefined && share.exp * 1000 <= nowMs) {
      return NONE_RESULT;
    }
    const sharePermUpper = (share.permission || SharePermission.READ).toUpperCase();
    if (
      sharePermUpper !== SharePermission.READ &&
      sharePermUpper !== SharePermission.COMMENT
    ) {
      return NONE_RESULT;
    }
    return {
      permission: DocPermission.READ,
      isShareAccess: true,
      sharePermission:
        sharePermUpper === SharePermission.COMMENT
          ? SharePermission.COMMENT
          : SharePermission.READ,
      allowExport: share.allowExport ?? true,
      isRestrictedChain: false,
      nearestRestrictedId: null,
    };
  }

  if (!userId || !workspaceMember) {
    return {
      ...NONE_RESULT,
      isRestrictedChain,
      nearestRestrictedId,
    };
  }

  const memberRole = (workspaceMember.role || '').toUpperCase();
  if (memberRole === UserRole.OWNER) {
    return {
      permission: DocPermission.OWNER,
      isShareAccess: false,
      sharePermission: null,
      allowExport: true,
      isRestrictedChain,
      nearestRestrictedId,
    };
  }

  const aclByDocId = new Map<string, DocPermission>();
  for (const entry of input.aclEntries || []) {
    if (entry.userId && entry.userId !== userId) continue;
    aclByDocId.set(
      entry.docId,
      normalizeDocPermission(entry.permission || DocPermission.READ),
    );
  }

  if (nearestRestrictedId) {
    const boundaryDoc = restrictedMap.get(nearestRestrictedId);
    let effective = aclByDocId.get(nearestRestrictedId);
    if (!effective) {
      effective =
        boundaryDoc?.createdBy && boundaryDoc.createdBy === userId
          ? DocPermission.EDIT
          : DocPermission.NONE;
    }
    if (effective === DocPermission.NONE) {
      return {
        ...NONE_RESULT,
        isRestrictedChain: true,
        nearestRestrictedId,
      };
    }

    // Users already admitted through the restricted ancestor may have an explicit child ACL override.
    if (nearestRestrictedId !== doc.id && aclByDocId.has(doc.id)) {
      const childOverride = aclByDocId.get(doc.id)!;
      if (childOverride !== DocPermission.NONE) {
        effective = childOverride;
      }
    }

    return {
      permission: effective,
      isShareAccess: false,
      sharePermission: null,
      allowExport: true,
      isRestrictedChain: true,
      nearestRestrictedId,
    };
  }

  if (aclByDocId.has(doc.id)) {
    const explicit = aclByDocId.get(doc.id)!;
    return {
      permission: explicit,
      isShareAccess: false,
      sharePermission: null,
      allowExport: true,
      isRestrictedChain: false,
      nearestRestrictedId: null,
    };
  }

  let inherited = DocPermission.NONE;
  if (memberRole === UserRole.ADMIN) inherited = DocPermission.ADMIN;
  else if (memberRole === UserRole.EDITOR) inherited = DocPermission.EDIT;
  else if (memberRole === UserRole.VIEWER) inherited = DocPermission.READ;

  return {
    permission: inherited,
    isShareAccess: false,
    sharePermission: null,
    allowExport: true,
    isRestrictedChain: false,
    nearestRestrictedId: null,
  };
}

export function isAtLeastEdit(permission: DocPermission): boolean {
  return (
    permission === DocPermission.EDIT ||
    permission === DocPermission.ADMIN ||
    permission === DocPermission.OWNER
  );
}

export function isDocAdmin(permission: DocPermission): boolean {
  return permission === DocPermission.ADMIN || permission === DocPermission.OWNER;
}

export function canViewHistoryOrAudit(
  permission: DocPermission,
  isShareAccess: boolean,
): boolean {
  return !isShareAccess && isAtLeastEdit(permission);
}

export function canManageDocumentAcls(
  permission: DocPermission,
  createdBy: string | null | undefined,
  userId: string | null | undefined,
  isShareAccess: boolean,
): boolean {
  if (isShareAccess) return false;
  return (
    isDocAdmin(permission) ||
    Boolean(userId && createdBy && createdBy === userId && permission === DocPermission.EDIT)
  );
}

export function canResolveComment(
  permission: DocPermission,
  isAuthor: boolean,
  isShareAccess: boolean,
  sharePermission?: SharePermission | null,
): boolean {
  if (permission === DocPermission.NONE) return false;
  if (isShareAccess) return sharePermission === SharePermission.COMMENT;
  return isAtLeastEdit(permission) || (permission === DocPermission.READ && isAuthor);
}

/** Compute search-index visibility fields for a document along its ancestor chain. */
export function resolveSearchVisibility(
  doc: PolicyDocumentNode,
  ancestors: PolicyDocumentNode[],
  aclEntries: PolicyAclEntry[],
): { isRestricted: boolean; allowedUserIds: string[] } {
  const pathIds = parseTreePathIds(doc.treePath, doc.id);
  const reversePathIds = [...pathIds].reverse();
  const restrictedMap = new Map<string, PolicyDocumentNode>();
  for (const ancestor of ancestors) {
    if (ancestor.isRestricted) restrictedMap.set(ancestor.id, ancestor);
  }
  if (doc.isRestricted) restrictedMap.set(doc.id, doc);

  const boundaryId = reversePathIds.find((id) => restrictedMap.has(id));
  if (!boundaryId) {
    return { isRestricted: false, allowedUserIds: [] };
  }

  const boundaryDoc = restrictedMap.get(boundaryId);
  const boundaryAcl = new Map<string, DocPermission>();
  for (const entry of aclEntries) {
    if (entry.docId === boundaryId && entry.userId) {
      boundaryAcl.set(
        entry.userId,
        normalizeDocPermission(entry.permission || DocPermission.READ),
      );
    }
  }

  // Enforce homomorphism with resolveDocumentAccess: explicit NONE on boundary overrides createdBy.
  const allowed = new Set<string>();
  if (boundaryDoc?.createdBy && boundaryAcl.get(boundaryDoc.createdBy) !== DocPermission.NONE) {
    allowed.add(boundaryDoc.createdBy);
  }
  for (const [userId, permission] of boundaryAcl) {
    if (permission !== DocPermission.NONE) {
      allowed.add(userId);
    }
  }
  return {
    isRestricted: true,
    allowedUserIds: Array.from(allowed),
  };
}

/** Resolve Redis URL consistently from REDIS_URL or REDIS_HOST/PORT/PASSWORD. */
export function resolveRedisConnectionUrl(env: {
  REDIS_URL?: string;
  REDIS_HOST?: string;
  REDIS_PORT?: string | number;
  REDIS_PASSWORD?: string;
}): string {
  const rawUrl = env.REDIS_URL?.trim();
  if (rawUrl) return rawUrl;

  const host = env.REDIS_HOST?.trim() || 'localhost';
  const port = Number(env.REDIS_PORT) || 6379;
  const password = env.REDIS_PASSWORD?.trim();
  if (password) {
    return `redis://:${encodeURIComponent(password)}@${host}:${port}`;
  }
  return `redis://${host}:${port}`;
}
