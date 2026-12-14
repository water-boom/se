import { hasRestrictedBoundary } from '../common/document-restriction';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  DocPermission,
  PolicyAclEntry,
  PolicyDocumentNode,
  PolicyShareContext,
  ResolvedDocumentAccess,
  parseTreePathIds,
  resolveDocumentAccess,
} from '@syncnote/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface RestrictedInheritance {
  boundaryId: string;
  boundary: {
    id: string;
    workspaceId: string;
    treePath: string;
    createdBy?: string | null;
  };
  acls: Array<{ userId: string; permission: string }>;
}

export interface ResolvePermissionOptions {
  includeDeleted?: boolean;
}

type PermissionDb = Pick<
  Prisma.TransactionClient,
  'document' | 'workspaceMember' | 'documentAcl'
>;

@Injectable()
export class DocumentPermissionGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const docId =
      request.params?.docId ||
      request.params?.id ||
      request.body?.docId ||
      request.query?.docId;

    if (!docId) {
      return true;
    }

    const user = request.user
      ? { userId: request.user.id || request.user.userId }
      : undefined;
    const sharePayload = request.sharePayload || request.user?.sharePayload;

    const access = await this.resolveAccess(docId, user, sharePayload);

    // 无权限时抛 NotFound，避免响应差异暴露文档 ID 存在性
    if (
      access.permission === DocPermission.NONE ||
      (access.permission as string) === 'NONE'
    ) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    request.effectivePermission = access.permission;
    request.documentAccess = access;
    return true;
  }

  /** 正交定稿治理锁校验：锁定态下禁止一切内容/元数据/位置/版本变更。 */
  public assertUnlocked(doc: {
    isLocked?: boolean;
    lockReason?: string | null;
  }): void {
    if (doc?.isLocked) {
      const reasonSuffix = doc.lockReason ? `（原因：${doc.lockReason}）` : '';
      throw new ForbiddenException(
        `文档已定稿锁定${reasonSuffix}，解锁前禁止修改`,
      );
    }
  }

  /** 判定文档自身或其祖先路径上是否存在受限节点（isRestricted = true）。 */
  public async hasRestrictedBoundary(
    doc: PolicyDocumentNode,
    db: Pick<Prisma.TransactionClient, 'document'> = this.prisma,
  ): Promise<boolean> {
    return hasRestrictedBoundary(db, doc);
  }

  /**
   * 查找文档最近的受限祖先边界，并汇总该边界的 ACL 白名单。
   * 用于“节点失去原受限祖先”时的权限继承（回收站孤儿恢复、跨边界移动）。
   */
  public async findRestrictedInheritance(
    doc: { id: string; workspaceId?: string; treePath: string; isRestricted?: boolean },
    db: Pick<Prisma.TransactionClient, 'document' | 'documentAcl'> = this.prisma,
  ): Promise<RestrictedInheritance | null> {
    const ancestorIds = parseTreePathIds(doc.treePath, doc.id).filter(
      (id) => id !== doc.id,
    );
    if (
      ancestorIds.length === 0 ||
      typeof db.document?.findMany !== 'function'
    ) {
      return null;
    }

    const rows = await db.document.findMany({
      where: {
        id: { in: ancestorIds },
        ...(doc.workspaceId ? { workspaceId: doc.workspaceId } : {}),
        isRestricted: true,
      },
      select: {
        id: true,
        workspaceId: true,
        treePath: true,
        createdBy: true,
      },
    });
    const byId = new Map<string, any>((rows || []).map((row: any) => [row.id, row]));
    const boundaryId = [...ancestorIds].reverse().find((id) => byId.has(id));
    if (!boundaryId) {
      return null;
    }

    const boundary = byId.get(boundaryId);
    const aclMap = new Map<string, string>();
    if (typeof (db.documentAcl as any)?.findMany === 'function') {
      const acls = await (db.documentAcl as any).findMany({
        where: { docId: boundaryId },
        select: { userId: true, permission: true },
      });
      for (const acl of acls || []) {
        aclMap.set(acl.userId, acl.permission || 'EDIT');
      }
    }
    if (boundary.createdBy && !aclMap.has(boundary.createdBy)) {
      aclMap.set(boundary.createdBy, 'EDIT');
    }

    return {
      boundaryId,
      boundary: {
        id: boundary.id,
        workspaceId: boundary.workspaceId,
        treePath: boundary.treePath,
        createdBy: boundary.createdBy,
      },
      acls: [...aclMap.entries()].map(([userId, permission]) => ({
        userId,
        permission,
      })),
    };
  }

  /**
   * 将受限边界继承落到目标文档：置 isRestricted=true，并复制边界 ACL。
   * replaceAcls=true 用于跨边界移动（避免子级旧 ACL 扩大可见范围）；
   * false 用于回收站孤儿恢复（保留文档已有 ACL，仅补边界白名单）。
   */
  public async applyRestrictedInheritance(
    tx: any,
    docId: string,
    inheritance: RestrictedInheritance,
    options?: { replaceAcls?: boolean },
  ): Promise<void> {
    await tx.document.update({
      where: { id: docId },
      data: { isRestricted: true },
    });

    if (!tx.documentAcl) {
      return;
    }

    if (options?.replaceAcls && typeof tx.documentAcl.deleteMany === 'function') {
      await tx.documentAcl.deleteMany({ where: { docId } });
    }

    if (!inheritance.acls.length) {
      return;
    }

    let existingUsers = new Set<string>();
    if (
      !options?.replaceAcls &&
      typeof tx.documentAcl.findMany === 'function'
    ) {
      const existing = await tx.documentAcl.findMany({ where: { docId } });
      existingUsers = new Set((existing || []).map((entry: any) => entry.userId));
    }

    const toCreate = inheritance.acls.filter(
      (acl) => !existingUsers.has(acl.userId),
    );
    if (toCreate.length === 0) {
      return;
    }

    const data = toCreate.map((acl) => ({
      docId,
      userId: acl.userId,
      permission: acl.permission,
    }));
    if (typeof tx.documentAcl.createMany === 'function') {
      await tx.documentAcl.createMany({ data });
    } else if (typeof tx.documentAcl.create === 'function') {
      for (const entry of data) {
        await tx.documentAcl.create({ data: entry });
      }
    }
  }

  /**
   * 完整解析文档访问上下文（委托 @syncnote/shared 权威策略引擎）：
   * 1. 外链凭证在受限节点/子树或已删除文档上严格拒绝；合法非受限外链映射为 READ
   * 2. 工作空间 OWNER 兜底拥有全空间最高权限
   * 3. 受限祖先/自身（isRestricted = true）阻断常规继承，且子级显式 ACL 仅对已穿透祖先白名单者生效
   * 4. 非受限文档支持单文档 ACL 显式覆盖，否则继承空间角色（ADMIN / EDITOR / VIEWER）
   */
  public async resolveAccess(
    docOrId: string | any,
    user?: { userId?: string; id?: string },
    sharePayload?: PolicyShareContext,
    db: PermissionDb = this.prisma,
    options?: ResolvePermissionOptions,
  ): Promise<ResolvedDocumentAccess> {
    let doc = docOrId;
    if (typeof docOrId === 'string') {
      doc = await db.document.findUnique({ where: { id: docOrId } });
    }

    if (!doc || (doc.isDeleted && !options?.includeDeleted)) {
      return resolveDocumentAccess({ doc: null });
    }

    const pathIds = parseTreePathIds(doc.treePath, doc.id);
    const reversePathIds = [...pathIds].reverse();

    const queryAllAncestorsForShare = Boolean(sharePayload);
    const rawAncestors =
      reversePathIds.length > 0 && typeof db.document?.findMany === 'function'
        ? await db.document.findMany({
            where: queryAllAncestorsForShare
              ? { id: { in: reversePathIds } }
              : { id: { in: reversePathIds }, isRestricted: true },
            select: {
              id: true,
              workspaceId: true,
              parentId: true,
              treePath: true,
              isDeleted: true,
              isRestricted: true,
              createdBy: true,
            },
          })
        : [];

    const ancestors: PolicyDocumentNode[] = (rawAncestors || []).map(
      (a: any) => ({
        id: a.id,
        workspaceId: a.workspaceId ?? doc.workspaceId,
        parentId: a.parentId,
        treePath: a.treePath,
        isDeleted: Boolean(a.isDeleted),
        // 非分享路径查询已限定 isRestricted = true，兼容部分单测 mock 未返回该布尔字段
        isRestricted: queryAllAncestorsForShare
          ? Boolean(a.isRestricted)
          : (a.isRestricted ?? true),
        createdBy: a.createdBy,
      }),
    );

    const restrictedIdSet = new Set<string>(
      ancestors.filter((a) => a.isRestricted).map((a) => a.id),
    );
    if (doc.isRestricted) {
      restrictedIdSet.add(doc.id);
    }
    const nearestRestrictedId =
      reversePathIds.find((id) => restrictedIdSet.has(id)) ?? null;

    // 外链请求无需查询工作区成员与 ACL，策略引擎会在受限链/过期时直接拒绝
    if (sharePayload) {
      const normalizedShare: PolicyShareContext = {
        docId: sharePayload.docId,
        rootDocId: sharePayload.rootDocId || sharePayload.docId,
        includeChildren: Boolean(sharePayload.includeChildren),
        workspaceId: sharePayload.workspaceId,
        permission: sharePayload.permission,
        shareToken: sharePayload.shareToken,
        allowExport: sharePayload.allowExport,
        expiresAt: sharePayload.expiresAt,
        exp: sharePayload.exp,
      };
      return resolveDocumentAccess({
        doc,
        ancestors,
        share: normalizedShare,
        options,
      });
    }

    const userId = user?.userId || user?.id;
    if (!userId) {
      return resolveDocumentAccess({
        doc,
        ancestors,
        options,
      });
    }

    const wsMember = await db.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: doc.workspaceId,
          userId,
        },
      },
    });

    if (!wsMember) {
      return resolveDocumentAccess({
        doc,
        ancestors,
        workspaceMember: null,
        userId,
        options,
      });
    }

    const targetAclDocIds = Array.from(
      new Set([
        ...(nearestRestrictedId ? [nearestRestrictedId] : []),
        doc.id,
      ]),
    );

    let aclEntries: PolicyAclEntry[] = [];
    if (typeof (db.documentAcl as any)?.findMany === 'function') {
      const found = await (db.documentAcl as any).findMany({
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
    } else if (typeof db.documentAcl?.findUnique === 'function') {
      for (const targetDocId of targetAclDocIds) {
        const entry = await db.documentAcl.findUnique({
          where: {
            docId_userId: {
              docId: targetDocId,
              userId,
            },
          },
        });
        if (entry) {
          aclEntries.push({
            docId: entry.docId ?? targetDocId,
            userId: entry.userId ?? userId,
            permission: entry.permission,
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
      options,
    });
  }

  /** 解析文档有效权限（兼容既有调用签名）。 */
  public async resolveEffectivePermission(
    docOrId: string | any,
    user?: { userId?: string; id?: string },
    sharePayload?: PolicyShareContext,
    db: PermissionDb = this.prisma,
    options?: ResolvePermissionOptions,
  ): Promise<DocPermission> {
    const access = await this.resolveAccess(
      docOrId,
      user,
      sharePayload,
      db,
      options,
    );
    return access.permission;
  }
}
