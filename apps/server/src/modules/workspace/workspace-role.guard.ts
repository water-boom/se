import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { WORKSPACE_ROLE_KEY } from './workspace-role.decorator';

export const ROLE_HIERARCHY: Record<UserRole, number> = {
  [UserRole.OWNER]: 4,
  [UserRole.ADMIN]: 3,
  [UserRole.EDITOR]: 2,
  [UserRole.VIEWER]: 1,
};

@Injectable()
export class WorkspaceRoleGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRole = this.reflector.getAllAndOverride<UserRole>(WORKSPACE_ROLE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRole) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user || !user.id) {
      throw new UnauthorizedException('用户未登录或凭据无效');
    }

    const wsId =
      request.params?.wsId ||
      request.params?.workspaceId ||
      request.body?.wsId ||
      request.body?.workspaceId ||
      request.query?.wsId ||
      request.query?.workspaceId;

    if (!wsId) {
      throw new ForbiddenException('缺少工作空间上下文');
    }

    const workspace = await this.prisma.workspace.findUnique({
      where: { id: wsId },
    });
    if (!workspace) {
      throw new NotFoundException('工作空间不存在');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: wsId,
          userId: user.id,
        },
      },
    });

    if (!membership) {
      throw new ForbiddenException('您不是该工作空间的成员，无权访问');
    }

    const userWeight = ROLE_HIERARCHY[membership.role as UserRole] ?? 0;
    const requiredWeight = ROLE_HIERARCHY[requiredRole] ?? 0;

    if (userWeight < requiredWeight) {
      throw new ForbiddenException('权限不足，无法执行此操作');
    }

    request.workspace = workspace;
    request.workspaceMember = membership;

    return true;
  }
}
