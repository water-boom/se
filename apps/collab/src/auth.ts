import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { DocPermission, UserRole } from '@syncnote/shared';

const MS_PER_SECOND = 1000;
const DEFAULT_ACCESS_TOKEN_TTL_S = 7200;

export interface DecodedJwtPayload {
  sub?: string;
  email?: string;
  username?: string;
  tokenType?: string;
  docId?: string;
  permission?: string;
  shareToken?: string;
  allowExport?: boolean;
  exp?: number;
  iat?: number;
  sid?: string;
  sessionExp?: number;
  [key: string]: any;
}

dotenv.config();
dotenv.config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });
export let prisma = new PrismaClient();
const sessionRedis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false,
});
sessionRedis.on('error', () => {});
let customSessionChecker: ((payload: DecodedJwtPayload) => Promise<boolean>) | null = null;

export function setCustomSessionChecker(checker: ((payload: DecodedJwtPayload) => Promise<boolean>) | null) {
  customSessionChecker = checker;
}

export async function isSessionActive(payload: DecodedJwtPayload): Promise<boolean> {
  if (payload.tokenType === 'share') return true;
  if (customSessionChecker) return customSessionChecker(payload);
  if (payload.tokenType !== 'access') return false;
  const now = Math.floor(Date.now() / MS_PER_SECOND);
  if (!payload.sub || !payload.exp || payload.exp <= now || (!payload.sid && !payload.iat) ||
      (payload.sessionExp && payload.sessionExp <= now)) return false;
  const key = payload.sid || `legacy:${payload.sub}:${payload.iat}:${payload.exp}`;
  if (sessionRedis.status === 'wait') await sessionRedis.connect();
  if (sessionRedis.status !== 'ready') throw new Error('会话校验服务不可用');
  return !(await sessionRedis.get(`auth:revoked:${key}`));
}

export function setPrismaClient(client: any) {
  prisma = client;
}

export function createJwtToken(
  payload: { sub?: string; email?: string; username?: string; tokenType?: string; exp?: number; [key: string]: any },
  secret?: string,
): string {
  const jwtSecret =
    secret ||
    process.env.JWT_ACCESS_SECRET ||
    'syncnote_access_super_secret_key_2026_at_least_32_bytes';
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
    const jwtSecret =
      secret ||
      process.env.JWT_ACCESS_SECRET ||
      'syncnote_access_super_secret_key_2026_at_least_32_bytes';
    if (!headerB64 || !payloadB64 || !signature) return null;
    const computedSignature = crypto
      .createHmac('sha256', jwtSecret)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');
    if (signature !== computedSignature) return null;

    const payloadStr = Buffer.from(payloadB64, 'base64url').toString('utf8');
    const payload = JSON.parse(payloadStr) as DecodedJwtPayload;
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

export async function checkDocAccess(
  docId: string,
  userId?: string,
  sharePayload?: { docId: string; permission: string; [key: string]: any },
): Promise<DocPermission> {
  if (customPermissionChecker) {
    return await customPermissionChecker(docId, userId, sharePayload);
  }

  // 外链凭据在登录与未登录时均生效，以支持匿名访客协同
  if (sharePayload) {
    if (sharePayload.docId !== docId || !sharePayload.shareToken ||
        (sharePayload.exp && Date.now() >= sharePayload.exp * 1000)) return DocPermission.NONE;
    const share = await prisma.documentShare.findUnique({
      where: { shareToken: sharePayload.shareToken },
      include: { document: { select: { isDeleted: true } } },
    });
    if (!share || share.docId !== docId || !share.document || share.document.isDeleted ||
        (share.expiresAt && share.expiresAt.getTime() <= Date.now()) ||
        share.permission !== sharePayload.permission || share.allowExport !== sharePayload.allowExport) {
      return DocPermission.NONE;
    }
    const permUpper = (share.permission || 'READ').toUpperCase();
    return permUpper === 'READ' || permUpper === 'COMMENT' ? DocPermission.READ : DocPermission.NONE;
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

  if (wsMember.role === UserRole.OWNER) {
    return DocPermission.OWNER;
  }

  const pathIds = doc.treePath ? doc.treePath.split('/').filter(Boolean) : [];
  if (!pathIds.includes(doc.id)) {
    pathIds.push(doc.id);
  }
  const reversePathIds = [...pathIds].reverse();

  const restrictedAncestors = await prisma.document.findMany({
    where: {
      id: { in: reversePathIds },
      isRestricted: true,
    },
    select: { id: true, createdBy: true },
  });

  if (restrictedAncestors.length > 0) {
    const restrictedMap = new Map<string, { id: string; createdBy?: string }>(
      restrictedAncestors.map((a: any) => [a.id, a]),
    );
    const nearestRestrictedId = reversePathIds.find((id) => restrictedMap.has(id));

    if (nearestRestrictedId) {
      const acl = await prisma.documentAcl.findUnique({
        where: {
          docId_userId: {
            docId: nearestRestrictedId,
            userId,
          },
        },
      });

      if (!acl) {
        const nearestDoc = restrictedMap.get(nearestRestrictedId);
        if (nearestDoc?.createdBy && nearestDoc.createdBy === userId) {
          return DocPermission.EDIT;
        }
        return DocPermission.NONE;
      }

      const permUpper = (acl.permission || 'READ').toUpperCase();
      if (permUpper === 'ADMIN') return DocPermission.ADMIN;
      if (permUpper === 'EDIT') return DocPermission.EDIT;
      return DocPermission.READ;
    }
  }

  const docAcl = await prisma.documentAcl?.findUnique?.({
    where: {
      docId_userId: {
        docId: doc.id,
        userId,
      },
    },
  });
  if (docAcl) {
    const permUpper = (docAcl.permission || 'READ').toUpperCase();
    if (permUpper === 'ADMIN') return DocPermission.ADMIN;
    return permUpper === 'EDIT' ? DocPermission.EDIT : DocPermission.READ;
  }

  if (wsMember.role === UserRole.ADMIN) return DocPermission.ADMIN;
  if (wsMember.role === UserRole.EDITOR) return DocPermission.EDIT;
  if (wsMember.role === UserRole.VIEWER) return DocPermission.READ;

  return DocPermission.NONE;
}
