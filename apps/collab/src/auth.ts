import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import {
  DocPermission,
  PolicyAclEntry,
  PolicyDocumentNode,
  parseTreePathIds,
  resolveDocumentAccess,
  resolveRedisConnectionUrl,
} from '@syncnote/shared';

const MS_PER_SECOND = 1000;
const DEFAULT_ACCESS_TOKEN_TTL_S = 7200;
const DEV_JWT_FALLBACK = 'syncnote_access_super_secret_key_2026_at_least_32_bytes';
const DEV_SHARE_FALLBACK = 'syncnote_share_link_jwt_secret_token_key_2026';

export interface DecodedJwtPayload {
  sub?: string;
  email?: string;
  username?: string;
  tokenType?: string;
  shareId?: string;
  rootDocId?: string;
  docId?: string;
  includeChildren?: boolean;
  permission?: string;
  shareToken?: string;
  allowExport?: boolean;
  disableCopy?: boolean;
  workspaceId?: string;
  exp?: number;
  iat?: number;
  sid?: string;
  sessionExp?: number;
  [key: string]: any;
}

dotenv.config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });
dotenv.config();
let prismaInstance: PrismaClient | null = null;
let customPrismaClient: any = null;

function getPrismaClient(): any {
  if (customPrismaClient) return customPrismaClient;
  if (!prismaInstance) {
    prismaInstance = new PrismaClient();
  }
  return prismaInstance;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getPrismaClient();
    const value = Reflect.get(client, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

function resolveJwtSecret(type?: string, override?: string): string {
  if (override) return override;
  const access = process.env.JWT_ACCESS_SECRET?.trim();
  const share = process.env.JWT_SHARE_SECRET?.trim();
  if (process.env.NODE_ENV === 'production') {
    if (!access || access.length < 32 || access === DEV_JWT_FALLBACK) {
      throw new Error('JWT_ACCESS_SECRET must be non-default and at least 32 characters in production');
    }
    if (share && (share.length < 32 || share === DEV_SHARE_FALLBACK)) {
      throw new Error('JWT_SHARE_SECRET must be non-default and at least 32 characters in production');
    }
  }
  return (type === 'share' && share && share !== DEV_SHARE_FALLBACK ? share : access) || DEV_JWT_FALLBACK;
}

export function validateJwtConfiguration(): void {
  resolveJwtSecret();
}

const sessionRedis = new Redis(resolveRedisConnectionUrl(process.env), {
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
});
sessionRedis.on('error', () => {});
let customSessionChecker: ((payload: DecodedJwtPayload) => Promise<boolean>) | null = null;

export function setCustomSessionChecker(
  checker: ((payload: DecodedJwtPayload) => Promise<boolean>) | null,
) {
  customSessionChecker = checker;
}

export async function isSessionActive(payload: DecodedJwtPayload): Promise<boolean> {
  if (payload.tokenType === 'share') return true;
  if (customSessionChecker) return customSessionChecker(payload);
  if (payload.tokenType !== 'access') return false;
  const now = Math.floor(Date.now() / MS_PER_SECOND);
  if (
    !payload.sub ||
    !payload.exp ||
    payload.exp <= now ||
    (!payload.sid && !payload.iat) ||
    (payload.sessionExp && payload.sessionExp <= now)
  ) {
    return false;
  }
  const key = payload.sid || `legacy:${payload.sub}:${payload.iat}:${payload.exp}`;
  if (sessionRedis.status === 'wait') await sessionRedis.connect();
  if (sessionRedis.status !== 'ready') throw new Error('会话校验服务不可用');

  const [revoked, minIatRaw] = await Promise.all([
    sessionRedis.get(`auth:revoked:${key}`),
    sessionRedis.get(`auth:user_min_iat:${payload.sub}`),
  ]);
  if (revoked) return false;
  if (minIatRaw && (!payload.iat || payload.iat < Number(minIatRaw))) {
    return false;
  }
  return true;
}

export function setPrismaClient(client: any) {
  customPrismaClient = client;
}

export function createJwtToken(
  payload: {
    sub?: string;
    email?: string;
    username?: string;
    tokenType?: string;
    exp?: number;
    [key: string]: any;
  },
  secret?: string,
): string {
  const jwtSecret = resolveJwtSecret(payload.tokenType, secret);
  const header = { alg: 'HS256', typ: 'JWT' };
  const fullPayload = {
    tokenType: payload.tokenType || 'access',
    iat: Math.floor(Date.now() / MS_PER_SECOND),
    exp: Math.floor(Date.now() / MS_PER_SECOND) + DEFAULT_ACCESS_TOKEN_TTL_S,
    email: payload.email || 'user@syncnote.test',
    username: payload.username || 'TestUser',
    ...payload,
  };
  const headerB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', jwtSecret)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');
  return `${headerB64}.${payloadB64}.${signature}`;
}

export function verifyJwtToken(token: string, secret?: string): DecodedJwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, signature] = parts;
    if (!headerB64 || !payloadB64 || !signature) return null;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    if (header?.alg !== 'HS256') return null;
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as DecodedJwtPayload;
    // The unverified type only selects the key. Claims are returned after signature verification.
    const jwtSecret = resolveJwtSecret(payload.tokenType, secret);
    const computedSignature = crypto
      .createHmac('sha256', jwtSecret)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expectedBuf = Buffer.from(computedSignature, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    if (payload.exp && Math.floor(Date.now() / MS_PER_SECOND) >= payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export type PermissionCheckerFn = (
  docId: string,
  userId?: string,
  sharePayload?: any,
) => Promise<DocPermission>;

let customPermissionChecker: PermissionCheckerFn | null = null;

export function setCustomPermissionChecker(fn: PermissionCheckerFn | null) {
  customPermissionChecker = fn;
}

async function fetchAncestors(
  treePath: string | null | undefined,
  docId: string,
  includeAllForShare = false,
): Promise<PolicyDocumentNode[]> {
  const pathIds = parseTreePathIds(treePath, docId);
  if (pathIds.length === 0 || typeof (prisma as any).document?.findMany !== 'function') {
    return [];
  }
  const rows = await (prisma as any).document.findMany({
    where: includeAllForShare
      ? { id: { in: pathIds } }
      : { id: { in: pathIds }, isRestricted: true },
    select: {
      id: true,
      workspaceId: true,
      parentId: true,
      treePath: true,
      isDeleted: true,
      isRestricted: true,
      createdBy: true,
    },
  });
  return (rows || []).map((a: any) => ({
    id: a.id,
    workspaceId: a.workspaceId ?? '',
    parentId: a.parentId,
    treePath: a.treePath,
    isDeleted: Boolean(a.isDeleted),
    isRestricted: includeAllForShare ? Boolean(a.isRestricted) : (a.isRestricted ?? true),
    createdBy: a.createdBy,
  }));
}

/** 实时校验文档访问权（委托 @syncnote/shared 权威三层策略模型）。 */
export async function checkDocAccess(
  docId: string,
  userId?: string,
  sharePayload?: {
    docId: string;
    rootDocId?: string;
    includeChildren?: boolean;
    workspaceId?: string;
    permission: string;
    [key: string]: any;
  },
): Promise<DocPermission> {
  if (customPermissionChecker) {
    return await customPermissionChecker(docId, userId, sharePayload);
  }

  if (sharePayload) {
    const rootDocId = sharePayload.rootDocId || sharePayload.docId;
    if (
      !rootDocId ||
      (!sharePayload.includeChildren && rootDocId !== docId) ||
      !sharePayload.shareToken ||
      (sharePayload.exp && Date.now() >= sharePayload.exp * MS_PER_SECOND)
    ) {
      return DocPermission.NONE;
    }
    const share = await prisma.documentShare.findUnique({
      where: { shareToken: sharePayload.shareToken },
      include: {
        document: {
          select: {
            id: true,
            workspaceId: true,
            parentId: true,
            treePath: true,
            isDeleted: true,
            isRestricted: true,
            createdBy: true,
          },
        },
      },
    });
    if (
      !share ||
      share.docId !== rootDocId ||
      !share.document ||
      share.document.isDeleted ||
      share.document.isRestricted ||
      share.permission !== sharePayload.permission ||
      share.allowExport !== sharePayload.allowExport ||
      Boolean((share as any).includeChildren) !== Boolean(sharePayload.includeChildren)
    ) {
      return DocPermission.NONE;
    }

    const includeChildren = Boolean((share as any).includeChildren);
    let targetDoc: any = share.document;
    if (docId !== share.docId) {
      if (!includeChildren || typeof (prisma as any).document?.findUnique !== 'function') {
        return DocPermission.NONE;
      }
      targetDoc = await prisma.document.findUnique({
        where: { id: docId },
        select: {
          id: true,
          workspaceId: true,
          parentId: true,
          treePath: true,
          isDeleted: true,
          isRestricted: true,
          createdBy: true,
        },
      });
      if (!targetDoc) {
        return DocPermission.NONE;
      }
    }

    const shareDoc: PolicyDocumentNode = {
      id: targetDoc.id ?? docId,
      workspaceId: targetDoc.workspaceId ?? share.document.workspaceId ?? '',
      parentId: targetDoc.parentId,
      treePath: targetDoc.treePath,
      isDeleted: targetDoc.isDeleted,
      isRestricted: targetDoc.isRestricted ?? false,
      createdBy: targetDoc.createdBy,
    };
    const ancestors = await fetchAncestors(shareDoc.treePath, docId, true);
    return resolveDocumentAccess({
      doc: shareDoc,
      ancestors,
      share: {
        docId: share.docId,
        rootDocId: share.docId,
        includeChildren,
        workspaceId: share.document.workspaceId ?? sharePayload.workspaceId,
        permission: share.permission,
        shareToken: share.shareToken,
        allowExport: share.allowExport,
        expiresAt: share.expiresAt,
        exp: sharePayload.exp,
      },
    }).permission;
  }

  if (!userId) {
    return DocPermission.NONE;
  }

  const doc = await prisma.document.findUnique({
    where: { id: docId },
  });
  if (!doc || doc.isDeleted) {
    return DocPermission.NONE;
  }

  const wsMember = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: doc.workspaceId,
        userId,
      },
    },
  });

  if (!wsMember) {
    return DocPermission.NONE;
  }

  const pathIds = parseTreePathIds(doc.treePath, doc.id);
  const reversePathIds = [...pathIds].reverse();
  const ancestors = await fetchAncestors(doc.treePath, doc.id, false);
  const restrictedIdSet = new Set(ancestors.filter((a) => a.isRestricted).map((a) => a.id));
  if (doc.isRestricted) restrictedIdSet.add(doc.id);
  const nearestRestrictedId = reversePathIds.find((id) => restrictedIdSet.has(id));

  const targetAclDocIds = Array.from(
    new Set([...(nearestRestrictedId ? [nearestRestrictedId] : []), doc.id]),
  );

  let aclEntries: PolicyAclEntry[] = [];
  if (typeof (prisma as any).documentAcl?.findMany === 'function') {
    const found = await (prisma as any).documentAcl.findMany({
      where: {
        docId: { in: targetAclDocIds },
        userId,
      },
    });
    aclEntries = (found || []).map((entry: any) => ({
      docId: entry.docId,
      userId: entry.userId ?? userId,
      permission: entry.permission,
    }));
  } else if (typeof (prisma as any).documentAcl?.findUnique === 'function') {
    for (const targetDocId of targetAclDocIds) {
      const acl = await prisma.documentAcl.findUnique({
        where: {
          docId_userId: {
            docId: targetDocId,
            userId,
          },
        },
      });
      if (acl) {
        aclEntries.push({
          docId: acl.docId ?? targetDocId,
          userId: acl.userId ?? userId,
          permission: acl.permission,
        });
      }
    }
  }

  return resolveDocumentAccess({
    doc,
    ancestors,
    workspaceMember: wsMember,
    aclEntries,
    userId,
  }).permission;
}
