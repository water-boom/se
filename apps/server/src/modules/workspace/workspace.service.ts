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
import { AuditService } from '../audit/audit.service';
import { MinioService } from '../attachment/minio.service';
import { SearchService } from '../search/search.service';
import { CreateWorkspaceRequestDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceRequestDto } from './dto/update-workspace.dto';
import { AddMemberRequestDto } from './dto/add-member.dto';
import { UpdateMemberRoleRequestDto } from './dto/update-member-role.dto';

@Injectable()
export class WorkspaceService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly auditService?: AuditService,
    @Optional() private readonly minioService?: MinioService,
    @Optional() private readonly searchService?: SearchService,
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

    await this.auditService?.recordLog({
      workspaceId: created.id,
      userId,
      action: AuditAction.WORKSPACE_CREATE,
      details: { name: created.name, slug: created.slug },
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
    if (!member || member.role !== UserRole.OWNER || ws.ownerId !== userId) {
      throw new ForbiddenException('仅空间所有者 (Owner) 可修改空间信息');
    }

    if (dto.storageQuotaBytes !== undefined) {
      const configuredMax = Number(process.env.MAX_WORKSPACE_STORAGE_QUOTA_BYTES || '');
      const maxQuotaBytes =
        Number.isFinite(configuredMax) && configuredMax >= 1024 * 1024
          ? Math.floor(configuredMax)
          : 10 * 1024 * 1024 * 1024;
      if (dto.storageQuotaBytes > maxQuotaBytes) {
        const maxGb = (maxQuotaBytes / (1024 * 1024 * 1024)).toFixed(2).replace(/\.00$/, '');
        throw new BadRequestException(`工作空间存储配额不能超过上限 ${maxGb}GB`);
      }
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
    if (!member || member.role !== UserRole.OWNER || ws.ownerId !== userId) {
      throw new ForbiddenException('仅空间所有者 (Owner) 可解散工作空间');
    }

    const [docRows, attRows] = await Promise.all([
      (this.prisma as any).document?.findMany
        ? (this.prisma as any).document.findMany({
            where: { workspaceId },
            select: { id: true },
          })
        : Promise.resolve([]),
      (this.prisma as any).attachment?.findMany
        ? (this.prisma as any).attachment.findMany({
            where: { workspaceId },
            select: { id: true, fileKey: true },
          })
        : Promise.resolve([]),
    ]);

    const docIds: string[] = Array.isArray(docRows) ? docRows.map((d: any) => d.id) : [];
    const attachmentIds: string[] = Array.isArray(attRows) ? attRows.map((a: any) => a.id) : [];
    const uniqueFileKeys: string[] = Array.from(
      new Set((Array.isArray(attRows) ? attRows : []).map((a: any) => a.fileKey).filter(Boolean)),
    );

    await this.auditService
      ?.recordLog({
        workspaceId,
        userId,
        action: AuditAction.WORKSPACE_DELETE,
        details: {
          name: ws.name,
          slug: ws.slug,
          documentCount: docIds.length,
          attachmentCount: attachmentIds.length,
        },
      })
      ?.catch?.(() => {});

    await this.prisma.workspace.delete({
      where: { id: workspaceId },
    });

    // Clean up external storage, full-text index, and Redis caches after durable commit.
    if (uniqueFileKeys.length > 0 && this.minioService) {
      await Promise.allSettled(uniqueFileKeys.map((key) => this.minioService!.deleteObject(key)));
    }
    if (docIds.length > 0 && this.searchService) {
      await this.searchService.deleteDocumentsIndex(docIds).catch(() => {});
    }
    if (this.redis) {
      await Promise.allSettled([
        ...attachmentIds.map((id) => this.redis!.del(`attachment:status:${id}`)),
        ...docIds.map((id) => this.redis!.del(`collab:saved_state:${id}`)),
      ]);
    }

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
      throw new ForbiddenException('只有所有者 (Owner) 可通过所有权转让交接，不可直接委派第二位所有者');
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

    await this.auditService
      ?.recordLog({
        workspaceId,
        userId: operatorUserId,
        action: AuditAction.MEMBER_ADD,
        details: {
          targetUserId: targetUser.id,
          targetEmail: targetUser.email,
          role: targetRole,
        },
      })
      ?.catch?.(() => {});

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
    const { updated, previousRole } = await this.prisma.$transaction(async (tx: any) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM workspace WHERE id = ${workspaceId} FOR UPDATE`;
      }
      const ws = await tx.workspace.findUnique({
        where: { id: workspaceId },
      });
      if (!ws) {
        throw new NotFoundException('工作空间不存在');
      }

      const operatorMember = await tx.workspaceMember.findUnique({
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

      let targetMember = await tx.workspaceMember.findFirst({
        where: { id: memberId, workspaceId },
        include: { user: true },
      });
      if (!targetMember) {
        targetMember = await tx.workspaceMember.findFirst({
          where: { userId: memberId, workspaceId },
          include: { user: true },
        });
      }
      if (!targetMember) {
        throw new NotFoundException('工作空间成员不存在');
      }

      if (targetMember.role === UserRole.OWNER || targetMember.userId === ws.ownerId) {
        if (operatorMember.role === UserRole.ADMIN) {
          throw new ForbiddenException('管理员无权修改所有者 (Owner) 的角色');
        }
        throw new ForbiddenException('工作空间必须保留至少一位所有者 (Owner) 且唯一，请先通过转让所有权交接');
      }

      if (dto.role === UserRole.OWNER) {
        throw new ForbiddenException('只有所有者 (Owner) 可通过所有权转让交接，不可直接委派第二位所有者');
      }

      if (operatorMember.role === UserRole.ADMIN) {
        if (targetMember.role === UserRole.ADMIN && targetMember.userId !== operatorUserId) {
          throw new ForbiddenException('管理员无权修改其他管理员的角色');
        }
      }

      const updatedMember = await tx.workspaceMember.update({
        where: { id: targetMember.id },
        data: { role: dto.role },
        include: { user: true },
      });
      if (targetMember.role === UserRole.ADMIN && dto.role !== UserRole.ADMIN) {
        await tx.workspaceInvitation.deleteMany({ where: { issuerId: targetMember.id } });
      }
      return { updated: updatedMember, previousRole: targetMember.role };
    });

    await this.auditService
      ?.recordLog({
        workspaceId,
        userId: operatorUserId,
        action: AuditAction.MEMBER_ROLE_UPDATE,
        details: {
          targetUserId: updated.user.id,
          fromRole: previousRole,
          toRole: updated.role,
        },
      })
      ?.catch?.(() => {});

    this.redis
      ?.publish?.(
        'channel:ws:member_removed',
        JSON.stringify({ workspaceId, userId: updated.user.id }),
      )
      ?.catch?.(() => {});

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

    if (targetMember.role === UserRole.OWNER || targetMember.userId === ws.ownerId) {
      throw new ForbiddenException('不可移除空间所有者 (Owner)');
    }

    if (operatorMember.role === UserRole.ADMIN) {
      if (targetMember.role === UserRole.ADMIN && targetMember.userId !== operatorUserId) {
        throw new ForbiddenException('管理员无权移除其他管理员');
      }
    }

    const affectedDocIds = await this.prisma.$transaction(async (tx: any) => {
      const docRows = typeof tx.document?.findMany === 'function'
        ? await tx.document.findMany({
            where: { workspaceId },
            select: { id: true },
          })
        : [];
      const docIds = (docRows || []).map((doc: any) => doc.id);

      const aclRows = docIds.length > 0 && typeof tx.documentAcl?.findMany === 'function'
        ? await tx.documentAcl.findMany({
            where: { userId: targetMember.userId, docId: { in: docIds } },
            select: { docId: true },
          })
        : [];
      const shareRows = docIds.length > 0 && typeof tx.documentShare?.findMany === 'function'
        ? await tx.documentShare.findMany({
            where: { createdBy: targetMember.userId, docId: { in: docIds } },
            select: { docId: true },
          })
        : [];

      await tx.workspaceMember.delete({
        where: { id: targetMember.id },
      });

      if (aclRows.length > 0 && typeof tx.documentAcl?.deleteMany === 'function') {
        await tx.documentAcl.deleteMany({
          where: { userId: targetMember.userId, docId: { in: docIds } },
        });
      }
      if (shareRows.length > 0 && typeof tx.documentShare?.deleteMany === 'function') {
        await tx.documentShare.deleteMany({
          where: { createdBy: targetMember.userId, docId: { in: docIds } },
        });
      }

      return Array.from(
        new Set([
          ...(aclRows || []).map((row: any) => row.docId),
          ...(shareRows || []).map((row: any) => row.docId),
        ]),
      );
    });

    await this.auditService
      ?.recordLog({
        workspaceId,
        userId: operatorUserId,
        action: AuditAction.MEMBER_REMOVE,
        details: {
          targetUserId: targetMember.userId,
          targetEmail: targetMember.user.email,
          removedAclDocIds: affectedDocIds,
        },
      })
      ?.catch?.(() => {});

    if (affectedDocIds.length > 0) {
      this.redis
        ?.publish?.(
          'channel:doc:acl_changed',
          JSON.stringify({ docId: affectedDocIds[0], affectedDocIds }),
        )
        ?.catch?.(() => {});
    }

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
    if (operatorUserId === targetUserId) {
      throw new BadRequestException('不能将所有权转让给当前本人');
    }

    await this.prisma.$transaction(async (tx: any) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM workspace WHERE id = ${workspaceId} FOR UPDATE`;
      }
      const ws = await tx.workspace.findUnique({
        where: { id: workspaceId },
      });
      if (!ws) {
        throw new NotFoundException('工作空间不存在');
      }

      const operatorMember = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: { workspaceId, userId: operatorUserId },
        },
      });
      if (
        !operatorMember ||
        operatorMember.role !== UserRole.OWNER ||
        ws.ownerId !== operatorUserId
      ) {
        throw new ForbiddenException('仅当前主所有者 (Owner) 可执行所有权转让');
      }

      const targetMember = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: { workspaceId, userId: targetUserId },
        },
      });
      if (!targetMember) {
        throw new NotFoundException('目标成员不属于该工作空间');
      }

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

    this.redis
      ?.publish?.(
        'channel:ws:member_removed',
        JSON.stringify({ workspaceId, userId: targetUserId }),
      )
      ?.catch?.(() => {});
    this.redis
      ?.publish?.(
        'channel:ws:member_removed',
        JSON.stringify({ workspaceId, userId: operatorUserId }),
      )
      ?.catch?.(() => {});

    return { success: true, newOwnerId: targetUserId };
  }
}
