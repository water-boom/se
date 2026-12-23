import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { AuditAction, InvitationPreview, UserRole, WorkspaceInvitation } from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';

const managers = [UserRole.OWNER, UserRole.ADMIN];
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const invalid = () => new NotFoundException('邀请已失效或已被使用，请联系管理员重新邀请。');

function summary({
  id,
  role,
  expiresAt,
}: {
  id: string;
  role: string;
  expiresAt: Date;
}): WorkspaceInvitation {
  if (role !== UserRole.VIEWER && role !== UserRole.EDITOR) throw invalid();
  return { id, role, expiresAt: expiresAt.toISOString() };
}

@Injectable()
export class InvitationService {
  constructor(private readonly prisma: PrismaService) {}

  async issue(workspaceId: string, userId: string, role: WorkspaceInvitation['role']) {
    const issuer = await this.prisma.workspaceMember.findFirst({
      where: { workspaceId, userId, role: { in: managers } },
    });
    if (!issuer) throw new ForbiddenException('仅空间管理员可邀请成员');
    const token = randomBytes(32).toString('hex');
    const created = await this.prisma.workspaceInvitation.create({
      data: {
        issuerId: issuer.id,
        tokenHash: digest(token),
        role,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      },
    });
    return { ...summary(created), token };
  }

  async list(workspaceId: string) {
    const items = await this.prisma.workspaceInvitation.findMany({
      where: { issuer: { workspaceId, role: { in: managers } }, expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: 'desc' },
    });
    return items.map(summary);
  }

  async revoke(workspaceId: string, id: string) {
    const result = await this.prisma.workspaceInvitation.deleteMany({
      where: { id, issuer: { workspaceId } },
    });
    if (!result.count) throw invalid();
    return { success: true };
  }

  async resolve(token: string, userId: string, accept: boolean): Promise<InvitationPreview> {
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.workspaceInvitation.findFirst({
        where: {
          tokenHash: digest(token),
          expiresAt: { gt: new Date() },
          issuer: { role: { in: managers } },
        },
        include: { issuer: { include: { workspace: { select: { name: true } } } } },
      });
      if (!item) throw invalid();
      const { workspaceId } = item.issuer;
      const member = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
      });
      const info = {
        ...summary(item),
        workspaceId,
        workspaceName: item.issuer.workspace.name,
        alreadyMember: Boolean(member),
      };
      if (!accept || member) return info;
      // Only the transaction that consumes the still-valid link may create membership.
      const consumed = await tx.workspaceInvitation.deleteMany({
        where: { id: item.id, expiresAt: { gt: new Date() }, issuer: { role: { in: managers } } },
      });
      if (!consumed.count) throw invalid();
      await tx.workspaceMember.create({ data: { workspaceId, userId, role: info.role } });
      await tx.auditLog.create({
        data: {
          workspaceId,
          userId: item.issuer.userId,
          action: AuditAction.MEMBER_ADD,
          details: { targetUserId: userId, role: info.role, invitationId: item.id },
        },
      });
      return info;
    });
  }
}
