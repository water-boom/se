import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole, WorkspaceMemberDto, WorkspaceSummary } from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateWorkspaceRequestDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceRequestDto } from './dto/update-workspace.dto';
import { AddMemberRequestDto } from './dto/add-member.dto';
import { UpdateMemberRoleRequestDto } from './dto/update-member-role.dto';

@Injectable()
export class WorkspaceService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateWorkspaceRequestDto): Promise<WorkspaceSummary> {
    const normalizedSlug = dto.slug.toLowerCase().trim();

    const existing = await this.prisma.workspace.findUnique({
      where: { slug: normalizedSlug },
    });
    if (existing) {
      throw new ConflictException('Slug 已被占用，请更换');
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const ws = await tx.workspace.create({
        data: {
          name: dto.name.trim(),
          slug: normalizedSlug,
          ownerId: userId,
          icon: dto.icon || null,
        },
      });

      await tx.workspaceMember.create({
        data: {
          workspaceId: ws.id,
          userId,
          role: UserRole.OWNER,
        },
      });

      return ws;
    });

    return {
      id: created.id,
      name: created.name,
      slug: created.slug,
      ownerId: created.ownerId,
      icon: created.icon,
      role: UserRole.OWNER,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async findAllForUser(userId: string): Promise<WorkspaceSummary[]> {
    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId },
      include: {
        workspace: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return memberships.map((m) => ({
      id: m.workspace.id,
      name: m.workspace.name,
      slug: m.workspace.slug,
      ownerId: m.workspace.ownerId,
      icon: m.workspace.icon,
      role: m.role as UserRole,
      createdAt: m.workspace.createdAt.toISOString(),
    }));
  }

  async findById(workspaceId: string, userId: string): Promise<WorkspaceSummary> {
    const ws = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!ws) {
      throw new NotFoundException('工作空间不存在');
    }

    const member = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
    });
    if (!member) {
      throw new ForbiddenException('您不是该工作空间的成员，无权访问');
    }

    return {
      id: ws.id,
      name: ws.name,
      slug: ws.slug,
      ownerId: ws.ownerId,
      icon: ws.icon,
      role: member.role as UserRole,
      createdAt: ws.createdAt.toISOString(),
    };
  }

  async update(
    workspaceId: string,
    userId: string,
    dto: UpdateWorkspaceRequestDto,
  ): Promise<WorkspaceSummary> {
    const ws = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!ws) {
      throw new NotFoundException('工作空间不存在');
    }

    const member = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
    });
    if (!member || member.role !== UserRole.OWNER) {
      throw new ForbiddenException('仅空间所有者 (Owner) 可修改空间信息');
    }

    const updated = await this.prisma.workspace.update({
      where: { id: workspaceId },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.icon !== undefined && { icon: dto.icon }),
      },
    });

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      ownerId: updated.ownerId,
      icon: updated.icon,
      role: UserRole.OWNER,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async delete(workspaceId: string, userId: string): Promise<{ success: boolean }> {
    const ws = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!ws) {
      throw new NotFoundException('工作空间不存在');
    }

    const member = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
    });
    if (!member || member.role !== UserRole.OWNER || ws.ownerId !== userId) {
      throw new ForbiddenException('仅空间所有者 (Owner) 可解散工作空间');
    }

    await this.prisma.workspace.delete({
      where: { id: workspaceId },
    });

    return { success: true };
  }

  async addMember(
    workspaceId: string,
    operatorUserId: string,
    dto: AddMemberRequestDto,
  ): Promise<WorkspaceMemberDto> {
    const ws = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!ws) {
      throw new NotFoundException('工作空间不存在');
    }

    const operatorMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: operatorUserId },
      },
    });
    if (!operatorMember) {
      throw new ForbiddenException('您不是该工作空间的成员，无权操作');
    }

    if (
      operatorMember.role !== UserRole.OWNER &&
      operatorMember.role !== UserRole.ADMIN
    ) {
      throw new ForbiddenException('权限不足，仅管理员或所有者可邀请成员');
    }

    const targetRole = dto.role || UserRole.EDITOR;
    if (targetRole === UserRole.OWNER) {
      if (operatorMember.role !== UserRole.OWNER) {
        throw new ForbiddenException('只有所有者 (Owner) 可委派所有者角色');
      }
      throw new BadRequestException('不能直接邀请为空间所有者，所有者仅支持通过转让机制变更');
    }

    const targetEmail = dto.email.trim().toLowerCase();
    const targetUser = await this.prisma.user.findUnique({
      where: { email: targetEmail },
    });
    if (!targetUser) {
      throw new NotFoundException('未找到指定邮箱的用户');
    }

    const existingMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: targetUser.id },
      },
    });
    if (existingMember) {
      throw new ConflictException('该用户已是工作空间成员');
    }

    const created = await this.prisma.workspaceMember.create({
      data: {
        workspaceId,
        userId: targetUser.id,
        role: targetRole,
      },
      include: {
        user: true,
      },
    });

    return {
      id: created.id,
      userId: created.user.id,
      username: created.user.username,
      email: created.user.email,
      avatarUrl: created.user.avatarUrl,
      role: created.role as UserRole,
      joinedAt: created.createdAt.toISOString(),
    };
  }

  async listMembers(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMemberDto[]> {
    const ws = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!ws) {
      throw new NotFoundException('工作空间不存在');
    }

    const member = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
    });
    if (!member) {
      throw new ForbiddenException('您不是该工作空间的成员，无权访问');
    }

    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: { user: true },
      orderBy: { createdAt: 'asc' },
    });

    return members.map((m) => ({
      id: m.id,
      userId: m.user.id,
      username: m.user.username,
      email: m.user.email,
      avatarUrl: m.user.avatarUrl,
      role: m.role as UserRole,
      joinedAt: m.createdAt.toISOString(),
    }));
  }

  async updateMemberRole(
    workspaceId: string,
    operatorUserId: string,
    memberId: string,
    dto: UpdateMemberRoleRequestDto,
  ): Promise<WorkspaceMemberDto> {
    const ws = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!ws) {
      throw new NotFoundException('工作空间不存在');
    }

    const operatorMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: operatorUserId },
      },
    });
    if (!operatorMember) {
      throw new ForbiddenException('您不是该工作空间的成员，无权操作');
    }

    if (
      operatorMember.role !== UserRole.OWNER &&
      operatorMember.role !== UserRole.ADMIN
    ) {
      throw new ForbiddenException('权限不足，仅管理员或所有者可调整成员角色');
    }

    let targetMember = await this.prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
      include: { user: true },
    });
    if (!targetMember) {
      targetMember = await this.prisma.workspaceMember.findFirst({
        where: { userId: memberId, workspaceId },
        include: { user: true },
      });
    }
    if (!targetMember) {
      throw new NotFoundException('工作空间成员不存在');
    }

    // Role-based hierarchy enforcement
    if (operatorMember.role === UserRole.ADMIN) {
      if (targetMember.role === UserRole.OWNER) {
        throw new ForbiddenException('管理员无权修改所有者 (Owner) 的角色');
      }
      if (dto.role === UserRole.OWNER) {
        throw new ForbiddenException('只有所有者 (Owner) 可委派所有者角色');
      }
      if (targetMember.role === UserRole.ADMIN && targetMember.userId !== operatorUserId) {
        throw new ForbiddenException('管理员无权修改其他管理员的角色');
      }
    }

    // 所有者转让机制 (Atomic Ownership Transfer)
    if (dto.role === UserRole.OWNER) {
      if (operatorMember.role !== UserRole.OWNER || operatorMember.userId !== ws.ownerId) {
        throw new ForbiddenException('只有当前空间主所有者 (Owner) 可转让所有者角色');
      }
      if (targetMember.userId === operatorMember.userId) {
        return {
          id: targetMember.id,
          userId: targetMember.user.id,
          username: targetMember.user.username,
          email: targetMember.user.email,
          avatarUrl: targetMember.user.avatarUrl,
          role: UserRole.OWNER,
          joinedAt: targetMember.createdAt.toISOString(),
        };
      }

      // 原子转让：在同一事务中完成原所有者自降为 ADMIN、新所有者晋升为 OWNER 并更新 workspace.ownerId
      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.workspaceMember.update({
          where: { id: operatorMember.id },
          data: { role: UserRole.ADMIN },
        });

        await tx.workspace.update({
          where: { id: workspaceId },
          data: { ownerId: targetMember.userId },
        });

        return await tx.workspaceMember.update({
          where: { id: targetMember.id },
          data: { role: UserRole.OWNER },
          include: { user: true },
        });
      });

      return {
        id: updated.id,
        userId: updated.user.id,
        username: updated.user.username,
        email: updated.user.email,
        avatarUrl: updated.user.avatarUrl,
        role: updated.role as UserRole,
        joinedAt: updated.createdAt.toISOString(),
      };
    }

    // 严禁直接降级唯一的 Owner（除非通过上述所有者转让）
    if (targetMember.role === UserRole.OWNER) {
      throw new ForbiddenException('工作空间必须保留至少一位所有者 (Owner)，不可降级最后一位所有者');
    }

    const updated = await this.prisma.workspaceMember.update({
      where: { id: targetMember.id },
      data: { role: dto.role },
      include: { user: true },
    });

    return {
      id: updated.id,
      userId: updated.user.id,
      username: updated.user.username,
      email: updated.user.email,
      avatarUrl: updated.user.avatarUrl,
      role: updated.role as UserRole,
      joinedAt: updated.createdAt.toISOString(),
    };
  }

  async removeMember(
    workspaceId: string,
    operatorUserId: string,
    memberId: string,
  ): Promise<{ success: boolean }> {
    const ws = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!ws) {
      throw new NotFoundException('工作空间不存在');
    }

    const operatorMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: operatorUserId },
      },
    });
    if (!operatorMember) {
      throw new ForbiddenException('您不是该工作空间的成员，无权操作');
    }

    if (
      operatorMember.role !== UserRole.OWNER &&
      operatorMember.role !== UserRole.ADMIN
    ) {
      throw new ForbiddenException('权限不足，仅管理员或所有者可移除成员');
    }

    let targetMember = await this.prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
      include: { user: true },
    });
    if (!targetMember) {
      targetMember = await this.prisma.workspaceMember.findFirst({
        where: { userId: memberId, workspaceId },
        include: { user: true },
      });
    }
    if (!targetMember) {
      throw new NotFoundException('工作空间成员不存在');
    }

    // Strictly forbid removing the Owner
    if (targetMember.role === UserRole.OWNER || targetMember.userId === ws.ownerId) {
      throw new ForbiddenException('不可移除空间所有者 (Owner)');
    }

    // Admin cannot remove other Admins
    if (operatorMember.role === UserRole.ADMIN) {
      if (targetMember.role === UserRole.ADMIN && targetMember.userId !== operatorUserId) {
        throw new ForbiddenException('管理员无权移除其他管理员');
      }
    }

    await this.prisma.workspaceMember.delete({
      where: { id: targetMember.id },
    });

    return { success: true };
  }
}
