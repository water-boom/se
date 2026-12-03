import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditLogDto } from '@syncnote/shared';

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async recordLog(params: {
    workspaceId?: string | null;
    docId?: string | null;
    userId?: string | null;
    action: string;
    details?: Record<string, any> | null;
    ipAddress?: string | null;
  }): Promise<void> {
    try {
      if (!this.prisma?.auditLog?.create) return;
      const details = { ...(params.details || {}) } as Record<string, any>;
      if (params.docId && details.documentTitle === undefined) {
        try {
          const doc = await this.prisma.document?.findUnique?.({
            where: { id: params.docId },
            select: { title: true },
          });
          if (doc?.title) details.documentTitle = doc.title;
        } catch {
          // 文档已删除时仍应写入日志，标题缺失不影响留痕。
        }
      }
      await this.prisma.auditLog.create({
        data: {
          workspaceId: params.workspaceId ?? null,
          docId: params.docId ?? null,
          userId: params.userId ?? null,
          action: params.action,
          details: Object.keys(details).length > 0 ? details : undefined,
          ipAddress: params.ipAddress ?? null,
        },
      });
    } catch (error) {
      this.logger.error(`Failed to record audit log: ${(error as Error).message}`);
    }
  }

  async getWorkspaceAuditLogs(
    workspaceId: string,
    query?: {
      docId?: string;
      action?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<AuditLogDto[]> {
    const where: any = { workspaceId };
    if (query?.docId) {
      where.docId = query.docId;
    }
    if (query?.action) {
      where.action = query.action;
    }

    const logs = await this.prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: query?.limit ? Number(query.limit) : 50,
      skip: query?.offset ? Number(query.offset) : 0,
      include: {
        user: {
          select: { username: true, avatarUrl: true },
        },
        document: {
          select: { title: true },
        },
      },
    });

    return logs.map((log: any) => ({
      id: log.id,
      workspaceId: log.workspaceId,
      docId: log.docId,
      docTitle: log.document?.title ?? (log.details as any)?.documentTitle ?? null,
      userId: log.userId,
      username: log.user?.username ?? null,
      userAvatar: log.user?.avatarUrl ?? null,
      action: log.action,
      details: log.details as Record<string, any> | null,
      ipAddress: log.ipAddress,
      createdAt: log.createdAt instanceof Date ? log.createdAt.toISOString() : String(log.createdAt),
    }));
  }

  async getDocumentAuditLogs(
    docId: string,
    query?: {
      limit?: number;
      offset?: number;
    },
  ): Promise<AuditLogDto[]> {
    const logs = await this.prisma.auditLog.findMany({
      where: { docId },
      orderBy: { createdAt: 'desc' },
      take: query?.limit ? Number(query.limit) : 50,
      skip: query?.offset ? Number(query.offset) : 0,
      include: {
        user: {
          select: { username: true, avatarUrl: true },
        },
        document: {
          select: { title: true },
        },
      },
    });

    return logs.map((log: any) => ({
      id: log.id,
      workspaceId: log.workspaceId,
      docId: log.docId,
      docTitle: log.document?.title ?? (log.details as any)?.documentTitle ?? null,
      userId: log.userId,
      username: log.user?.username ?? null,
      userAvatar: log.user?.avatarUrl ?? null,
      action: log.action,
      details: log.details as Record<string, any> | null,
      ipAddress: log.ipAddress,
      createdAt: log.createdAt instanceof Date ? log.createdAt.toISOString() : String(log.createdAt),
    }));
  }
}
