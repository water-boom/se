import { isISO8601 } from 'class-validator';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AuditLogDto,
  DocPermission,
  PolicyAclEntry,
  PolicyDocumentNode,
  UserRole,
  parseTreePathIds,
  resolveDocumentAccess,
} from '@syncnote/shared';

const DEFAULT_AUDIT_LIMIT = 50;
const MAX_AUDIT_LIMIT = 200;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  private parsePagination(
    limit?: number | string,
    offset?: number | string,
  ): { take: number; skip: number } {
    const parseNonNegativeInt = (raw: number | string | undefined, label: string): number | undefined => {
      if (raw === undefined || raw === null || raw === '') return undefined;
      const text = String(raw).trim();
      if (!/^\d+$/.test(text)) {
        throw new BadRequestException(`${label} 必须为非负整数`);
      }
      const value = Number(text);
      if (!Number.isSafeInteger(value)) {
        throw new BadRequestException(`${label} 超出安全整数范围`);
      }
      return value;
    };

    const parsedLimit = parseNonNegativeInt(limit, 'limit');
    if (parsedLimit !== undefined && parsedLimit < 1) {
      throw new BadRequestException('limit 必须为大于等于 1 的整数');
    }
    const parsedOffset = parseNonNegativeInt(offset, 'offset');

    return {
      take: parsedLimit === undefined ? DEFAULT_AUDIT_LIMIT : Math.min(parsedLimit, MAX_AUDIT_LIMIT),
      skip: parsedOffset ?? 0,
    };
  }

  private normalizeTreePath(treePath: string | null | undefined, docId: string): string {
    const raw = (treePath || `/${docId}/`).trim();
    const withLead = raw.startsWith('/') ? raw : `/${raw}`;
    return withLead.endsWith('/') ? withLead : `${withLead}/`;
  }

  /**
   * 计算非 OWNER 管理员在指定空间内无权查看审计留痕的受限文档 ID 列表。
   * 对 isDeleted 传 false 以便仅依据受限边界与 ACL 隔离，不误屏蔽普通已删除文档的留痕。
   */
  private async findDeniedDocIdsForMember(
    workspaceId: string,
    userId: string,
    targetDocId?: string,
  ): Promise<string[]> {
    if (
      !this.prisma.workspaceMember?.findUnique ||
      !this.prisma.document?.findMany
    ) {
      return [];
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
      select: { role: true },
    });
    if (!membership || membership.role === UserRole.OWNER) {
      return [];
    }

    const docSelect = {
      id: true,
      workspaceId: true,
      parentId: true,
      treePath: true,
      isDeleted: true,
      isRestricted: true,
      createdBy: true,
    };

    let candidateDocs: any[] = [];
    let allRestrictedDocs: any[] = [];

    if (targetDocId) {
      const target = await this.prisma.document.findUnique?.({
        where: { id: targetDocId },
        select: docSelect,
      });
      if (!target || target.workspaceId !== workspaceId) {
        return [];
      }
      candidateDocs = [target];
      const ancestorIds = parseTreePathIds(target.treePath, target.id);
      if (ancestorIds.length > 0) {
        allRestrictedDocs =
          (await this.prisma.document.findMany({
            where: {
              id: { in: ancestorIds },
              workspaceId,
              isRestricted: true,
            },
            select: docSelect,
          })) || [];
      }
    } else {
      allRestrictedDocs =
        (await this.prisma.document.findMany({
          where: { workspaceId, isRestricted: true },
          select: docSelect,
        })) || [];

      const docMap = new Map<string, any>();
      for (const r of allRestrictedDocs) {
        docMap.set(r.id, r);
      }

      if (allRestrictedDocs.length > 0) {
        const descendants =
          (await this.prisma.document.findMany({
            where: {
              workspaceId,
              OR: allRestrictedDocs.map((r: any) => ({
                treePath: { startsWith: this.normalizeTreePath(r.treePath, r.id) },
              })),
            },
            select: docSelect,
          })) || [];
        for (const d of descendants) {
          docMap.set(d.id, d);
        }
      }

      // 兼容可能存在显式 ACL 记录的非受限文档
      if (typeof (this.prisma as any).documentAcl?.findMany === 'function') {
        const userAcls =
          (await (this.prisma as any).documentAcl.findMany({
            where: { userId, document: { workspaceId } },
            select: { docId: true },
          })) || [];
        const missingIds = userAcls
          .map((a: any) => a.docId)
          .filter((id: string) => id && !docMap.has(id));
        if (missingIds.length > 0) {
          const extraDocs =
            (await this.prisma.document.findMany({
              where: { id: { in: missingIds }, workspaceId },
              select: docSelect,
            })) || [];
          for (const d of extraDocs) {
            docMap.set(d.id, d);
          }
        }
      }

      candidateDocs = Array.from(docMap.values());
    }

    if (candidateDocs.length === 0) {
      return [];
    }

    const aclDocIds = Array.from(
      new Set([
        ...candidateDocs.map((d) => d.id),
        ...allRestrictedDocs.map((d) => d.id),
      ]),
    );

    const aclsByDoc = new Map<string, PolicyAclEntry[]>();
    if (typeof (this.prisma as any).documentAcl?.findMany === 'function' && aclDocIds.length > 0) {
      const rows =
        (await (this.prisma as any).documentAcl.findMany({
          where: { docId: { in: aclDocIds }, userId },
          select: { docId: true, userId: true, permission: true },
        })) || [];
      for (const row of rows) {
        const list = aclsByDoc.get(row.docId) || [];
        list.push({ docId: row.docId, userId: row.userId ?? userId, permission: row.permission });
        aclsByDoc.set(row.docId, list);
      }
    }

    const restrictedById = new Map<string, PolicyDocumentNode>();
    for (const r of allRestrictedDocs) {
      restrictedById.set(r.id, {
        id: r.id,
        workspaceId: r.workspaceId,
        parentId: r.parentId,
        treePath: r.treePath,
        isDeleted: false,
        isRestricted: true,
        createdBy: r.createdBy,
      });
    }

    const deniedIds: string[] = [];
    for (const doc of candidateDocs) {
      const pathIds = parseTreePathIds(doc.treePath, doc.id);
      const ancestors: PolicyDocumentNode[] = pathIds
        .map((id) => restrictedById.get(id))
        .filter((node): node is PolicyDocumentNode => Boolean(node));
      const aclEntries: PolicyAclEntry[] = [];
      for (const id of new Set([...pathIds, doc.id])) {
        const entries = aclsByDoc.get(id);
        if (entries) aclEntries.push(...entries);
      }
      const access = resolveDocumentAccess({
        doc: {
          id: doc.id,
          workspaceId: doc.workspaceId,
          parentId: doc.parentId,
          treePath: doc.treePath,
          isDeleted: false,
          isRestricted: Boolean(doc.isRestricted),
          createdBy: doc.createdBy,
        },
        ancestors,
        workspaceMember: membership,
        aclEntries,
        userId,
      });
      if (access.permission === DocPermission.NONE) {
        deniedIds.push(doc.id);
      }
    }

    return deniedIds;
  }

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
      startAt?: string;
      endAt?: string;
      limit?: number | string;
      offset?: number | string;
    },
    userId?: string,
  ): Promise<AuditLogDto[]> {
    const { take, skip } = this.parsePagination(query?.limit, query?.offset);
    const where: any = { workspaceId };
    if (query?.docId) {
      where.docId = query.docId;
    }
    if (query?.action) {
      where.action = query.action;
    }

    const { startAt, endAt } = query || {};
    const parseDate = (value: string | undefined) => {
      if (value === undefined) return undefined;
      if (!isISO8601(value, { strict: true }) || !Number.isFinite(Date.parse(value))) {
        throw new BadRequestException('审计时间必须为有效的 ISO-8601 日期');
      }
      return new Date(value);
    };
    const gte = parseDate(startAt);
    const lte = parseDate(endAt);
    if (gte && lte && gte > lte) throw new BadRequestException('审计开始时间不能晚于结束时间');
    if (gte || lte) {
      where.createdAt = { ...(gte ? { gte } : {}), ...(lte ? { lte } : {}) };
    }

    if (userId) {
      const deniedDocIds = await this.findDeniedDocIdsForMember(
        workspaceId,
        userId,
        query?.docId,
      );
      if (deniedDocIds.length > 0) {
        if (query?.docId && deniedDocIds.includes(query.docId)) {
          return [];
        }
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : []),
          {
            OR: [
              { docId: null },
              { docId: { notIn: deniedDocIds } },
            ],
          },
        ];
      }
    }

    const logs = await this.prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
      skip,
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
      limit?: number | string;
      offset?: number | string;
    },
  ): Promise<AuditLogDto[]> {
    const { take, skip } = this.parsePagination(query?.limit, query?.offset);
    const logs = await this.prisma.auditLog.findMany({
      where: { docId },
      orderBy: { createdAt: 'desc' },
      take,
      skip,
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
