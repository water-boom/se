import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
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

  /** 解析文档有效权限。外链凭证优先于成员关系，对匿名与已登录用户同等生效。 */
  public async resolveEffectivePermission(
    docOrId: string | any,
    user?: { userId?: string; id?: string },
    sharePayload?: { docId: string; permission: string },
  ): Promise<DocPermission> {
    let doc = docOrId;
    if (typeof docOrId === 'string') {
      doc = await this.prisma.document.findUnique({ where: { id: docOrId } });
    }

    if (!doc || doc.isDeleted) {
      return DocPermission.NONE;
    }

    // 外链凭据在登录与未登录时均生效，以支持匿名访客协同
    if (sharePayload && sharePayload.docId === doc.id) {
      return sharePayload.permission === 'EDIT' ? DocPermission.EDIT : DocPermission.READ;
    }

    const userId = user?.userId || user?.id;
    if (!userId) {
      return DocPermission.NONE;
    }

    // 工作区所有者拥有文档最高权限
    const wsMember = await this.prisma.workspaceMember.findUnique({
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

    // 自底向上匹配最近的受限祖先节点 ACL
    const pathIds = doc.treePath ? doc.treePath.split('/').filter(Boolean) : [];
    if (!pathIds.includes(doc.id)) {
      pathIds.push(doc.id);
    }
    const reversePathIds = [...pathIds].reverse();

    const restrictedAncestors = await this.prisma.document.findMany({
      where: {
        id: { in: reversePathIds },
        isRestricted: true,
      },
      select: { id: true },
    });

    if (restrictedAncestors.length > 0) {
      const restrictedSet = new Set(restrictedAncestors.map((a: { id: string }) => a.id));
      const nearestRestrictedId = reversePathIds.find((id) => restrictedSet.has(id));

      if (nearestRestrictedId) {
        const acl = await this.prisma.documentAcl.findUnique({
          where: {
            docId_userId: {
              docId: nearestRestrictedId,
              userId,
            },
          },
        });

        if (!acl) {
          // 未在最近受限节点的白名单中
          return DocPermission.NONE;
        }

        const permUpper = (acl.permission || 'READ').toUpperCase();
        if (permUpper === 'ADMIN') return DocPermission.ADMIN;
        if (permUpper === 'EDIT') return DocPermission.EDIT;
        return DocPermission.READ;
      }
    }

    // 无受限阻断时继承工作区成员默认角色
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
