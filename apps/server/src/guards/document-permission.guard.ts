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

    // 未授权用户访问独立受限页面统一返回 404（Safe 404 Obfuscation）
    if (permission === DocPermission.NONE || (permission as string) === 'NONE') {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    request.effectivePermission = permission;
    return true;
  }

  /**
   * 三级权限判定核心逻辑 (COMP-04)
   * 严格遵循铁律：受控外链分享凭据对已登录用户与匿名访客一视同仁，严禁出现 !userId 阻断
   */
  public async resolveEffectivePermission(
    docOrId: string | any,
    user?: { userId?: string; id?: string },
    sharePayload?: { docId: string; permission: string; shareToken?: string; allowExport?: boolean; [key: string]: any },
  ): Promise<DocPermission> {
    let doc = docOrId;
    if (typeof docOrId === 'string') {
      doc = await this.prisma.document.findUnique({ where: { id: docOrId } });
    }

    if (!doc || doc.isDeleted) {
      return DocPermission.NONE;
    }

    // 1. 第一优先级：受控外链分享凭证（登录用户与匿名访客一视同仁，零阻断）
    if (sharePayload && sharePayload.docId === doc.id) {
      if ((sharePayload as any).shareToken) {
        const share = await this.prisma.documentShare.findUnique({
          where: { shareToken: (sharePayload as any).shareToken },
        });
        if (!share || (share.expiresAt && share.expiresAt.getTime() < Date.now())) {
          return DocPermission.NONE;
        }
      }
      return sharePayload.permission === 'EDIT' ? DocPermission.EDIT : DocPermission.READ;
    }

    const userId = user?.userId || user?.id;
    if (!userId) {
      return DocPermission.NONE;
    }

    // 2. 第二优先级：空间最高所有者（Owner）具备无条件越过一切隔离特权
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

    // 3. 第三优先级：自底向上就近匹配祖先受限节点的 ACL 白名单（树形门控）
    const pathIds = doc.treePath ? doc.treePath.split('/').filter(Boolean) : [];
    if (!pathIds.includes(doc.id)) {
      pathIds.push(doc.id);
    }
    // 逆序排列：自当前节点向根节点逐级就近向上查找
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
      // 寻找最近的受限节点
      const nearestRestrictedId = reversePathIds.find((id) => restrictedSet.has(id));

      if (nearestRestrictedId) {
        // 仅检查该最近受限节点上的显式 ACL 白名单
        const acl = await this.prisma.documentAcl.findUnique({
          where: {
            docId_userId: {
              docId: nearestRestrictedId,
              userId,
            },
          },
        });

        if (!acl) {
          return DocPermission.NONE; // 被最近的受限父节点阻断，彻底无权
        }

        const permUpper = (acl.permission || 'READ').toUpperCase();
        if (permUpper === 'ADMIN') return DocPermission.ADMIN;
        if (permUpper === 'EDIT') return DocPermission.EDIT;
        return DocPermission.READ;
      }
    }

    // 4. 第四优先级：无任何受限阻断，完全继承工作空间成员默认角色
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
