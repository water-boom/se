import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DocPermission, UserRole } from '@syncnote/shared';
import { PrismaService } from '../prisma/prisma.service';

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

    const permission = await this.resolveEffectivePermission(
      docId,
      user,
      sharePayload,
    );

    // 无权限时抛 NotFound，避免响应差异暴露文档 ID 存在性
    if (permission === DocPermission.NONE || (permission as string) === 'NONE') {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    request.effectivePermission = permission;
    return true;
  }

  /** 正交定稿治理锁校验：锁定态下禁止一切内容/元数据/位置/版本变更。 */
  public assertUnlocked(doc: { isLocked?: boolean; lockReason?: string | null }): void {
    if (doc?.isLocked) {
      const reasonSuffix = doc.lockReason ? `（原因：${doc.lockReason}）` : '';
      throw new ForbiddenException(`文档已定稿锁定${reasonSuffix}，解锁前禁止修改`);
    }
  }

  /**
   * 解析文档有效权限（三层复合判定）：
   * 1. 外链凭证仅授予受控只读/评论视图（绝不授予文档编辑权限）
   * 2. 工作空间 OWNER 兜底拥有全空间最高权限
   * 3. 受限祖先/自身（isRestricted = true）阻断常规继承：仅创建者与 ACL 白名单可访问，未授权 ADMIN 同样不可越权
   * 4. 非受限文档支持单文档 ACL 显式覆盖，否则继承空间角色（ADMIN / EDITOR / VIEWER）
   */
  public async resolveEffectivePermission(
    docOrId: string | any,
    user?: { userId?: string; id?: string },
    sharePayload?: { docId: string; permission: string },
    db: Pick<Prisma.TransactionClient, 'document' | 'workspaceMember' | 'documentAcl'> = this.prisma,
  ): Promise<DocPermission> {
    let doc = docOrId;
    if (typeof docOrId === 'string') {
      doc = await db.document.findUnique({ where: { id: docOrId } });
    }

    if (!doc || doc.isDeleted) {
      return DocPermission.NONE;
    }

    // 外链凭据在登录与未登录时均生效，权限仅映射为 READ（评论权由 CommentService 二次校验 SharePermission.COMMENT）
    if (sharePayload && sharePayload.docId === doc.id) {
      return DocPermission.READ;
    }

    const userId = user?.userId || user?.id;
    if (!userId) {
      return DocPermission.NONE;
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
      return DocPermission.NONE;
    }

    if (wsMember.role === UserRole.OWNER) {
      return DocPermission.OWNER;
    }

    // 自底向上匹配最近的受限节点 ACL
    const pathIds = doc.treePath ? doc.treePath.split('/').filter(Boolean) : [];
    if (!pathIds.includes(doc.id)) {
      pathIds.push(doc.id);
    }
    const reversePathIds = [...pathIds].reverse();

    const restrictedAncestors = await db.document.findMany({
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
        const acl = await db.documentAcl.findUnique({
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

    // 非受限文档优先检查是否存在显式单文档 ACL 覆盖
    const docAcl = await db.documentAcl.findUnique({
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

    // 无受限阻断与显式覆盖时继承工作区成员默认角色
    if (wsMember.role === UserRole.ADMIN) {
      return DocPermission.ADMIN;
    }
    if (wsMember.role === UserRole.EDITOR) {
      return DocPermission.EDIT;
    }
    if (wsMember.role === UserRole.VIEWER) {
      return DocPermission.READ;
    }

    return DocPermission.NONE;
  }
}
