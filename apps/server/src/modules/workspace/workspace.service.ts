import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditAction, UserRole, WorkspaceMemberDto, WorkspaceSummary } from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { CreateWorkspaceRequestDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceRequestDto } from './dto/update-workspace.dto';
import { AddMemberRequestDto } from './dto/add-member.dto';
import { UpdateMemberRoleRequestDto } from './dto/update-member-role.dto';

@Injectable()
export class WorkspaceService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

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
      storageQuotaBytes: Number((created as any).storageQuotaBytes ?? 1073741824),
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
      storageQuotaBytes: Number((m.workspace as any).storageQuotaBytes ?? 1073741824),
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
      storageQuotaBytes: Number((ws as any).storageQuotaBytes ?? 1073741824),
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
        ...(dto.storageQuotaBytes !== undefined && {
          storageQuotaBytes: BigInt(dto.storageQuotaBytes),
        }),
      },
    });

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      ownerId: updated.ownerId,
      icon: updated.icon,
      storageQuotaBytes: Number((updated as any).storageQuotaBytes ?? 1073741824),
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
    if (!member || member.role !== UserRole.OWNER) {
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
    if (targetRole === UserRole.OWNER && operatorMember.role !== UserRole.OWNER) {
      throw new ForbiddenException('只有所有者 (Owner) 可委派所有者角色');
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

    // Strictly prevent downgrading or changing the last Owner
    if (targetMember.role === UserRole.OWNER && dto.role !== UserRole.OWNER) {
      const ownerCount = await this.prisma.workspaceMember.count({
        where: { workspaceId, role: UserRole.OWNER },
      });
      if (ownerCount <= 1) {
        throw new ForbiddenException(
          '工作空间必须保留至少一位所有者 (Owner)，不可降级最后一位所有者',
        );
      }

      // If the target is the workspace creator/primary owner (ws.ownerId)
      if (targetMember.userId === ws.ownerId) {
        if (operatorMember.userId !== ws.ownerId) {
          throw new ForbiddenException('不可修改空间创建者 (Primary Owner) 的所有者角色');
        }
        // Primary owner demoting themselves: transfer primary ownership to another existing Owner
        const otherOwner = await this.prisma.workspaceMember.findFirst({
          where: {
            workspaceId,
            role: UserRole.OWNER,
            userId: { not: targetMember.userId },
          },
        });
        if (!otherOwner) {
          throw new ForbiddenException(
            '工作空间必须保留至少一位所有者 (Owner)，不可降级最后一位所有者',
          );
        }
        await this.prisma.workspace.update({
          where: { id: workspaceId },
          data: { ownerId: otherOwner.userId },
        });
      }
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

    this.redis
      ?.publish?.(
        'channel:ws:member_removed',
        JSON.stringify({ workspaceId, userId: targetMember.userId }),
      )
      ?.catch?.(() => {});

    return { success: true };
  }

  async transferOwner(
    workspaceId: string,
    operatorUserId: string,
    targetUserId: string,
  ): Promise<{ success: boolean; newOwnerId: string }> {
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
    if (!operatorMember || operatorMember.role !== UserRole.OWNER) {
      throw new ForbiddenException('仅当前所有者 (Owner) 可执行所有权转让');
    }

    if (operatorUserId === targetUserId) {
      throw new BadRequestException('不能将所有权转让给当前本人');
    }

    const targetMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: targetUserId },
      },
    });
    if (!targetMember) {
      throw new NotFoundException('目标成员不属于该工作空间');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.workspace.update({
        where: { id: workspaceId },
        data: { ownerId: targetUserId },
      });
      await tx.workspaceMember.update({
        where: { id: targetMember.id },
        data: { role: UserRole.OWNER },
      });
      await tx.workspaceMember.update({
        where: { id: operatorMember.id },
        data: { role: UserRole.ADMIN },
      });
      await tx.auditLog?.create?.({
        data: {
          workspaceId,
          userId: operatorUserId,
          action: AuditAction.WORKSPACE_OWNER_TRANSFER,
          details: { fromUserId: operatorUserId, toUserId: targetUserId },
        },
      });
    });

    return { success: true, newOwnerId: targetUserId };
  }
}
