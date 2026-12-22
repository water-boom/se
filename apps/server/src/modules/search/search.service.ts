import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  DocPermission,
  PolicyAclEntry,
  PolicyDocumentNode,
  SearchResultItem,
  SearchSortOrder,
  UserRole,
  parseTreePathIds,
  resolveDocumentAccess,
  resolveSearchVisibility,
} from '@syncnote/shared';
import Redis from 'ioredis';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import {
  DocumentSearchRecord,
  MeiliSearchService,
} from './meilisearch.service';
import { SearchQueryRequestDto } from './dto/search-query.dto';

interface ParsedSearchCriteria {
  keyword: string;
  limit: number;
  oversampleLimit: number;
  tagId?: string;
  isLocked?: boolean;
  createdBy?: string;
  updatedAfterDate?: Date;
  updatedAfterTs?: number;
  updatedBeforeDate?: Date;
  updatedBeforeTs?: number;
  sort: SearchSortOrder;
  hasFilters: boolean;
}

interface WorkspaceMembershipContext {
  workspaceId: string;
  role: string;
}

function escapeMeiliFilterValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value as any);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function toTimestampMs(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  const parsed = new Date(value as any);
  return Number.isNaN(parsed.getTime()) ? Date.now() : parsed.getTime();
}

function highlightText(text: string, keyword: string, maxSnippetLen?: number): string {
  const source = text || '';
  if (!keyword) {
    return maxSnippetLen && source.length > maxSnippetLen
      ? `${source.slice(0, maxSnippetLen)}…`
      : source;
  }

  let snippet = source;
  if (maxSnippetLen && source.length > maxSnippetLen) {
    const idx = source.toLowerCase().indexOf(keyword.toLowerCase());
    if (idx === -1) {
      snippet = `${source.slice(0, maxSnippetLen)}…`;
    } else {
      const half = Math.floor(maxSnippetLen / 2);
      const start = Math.max(0, idx - half);
      const end = Math.min(source.length, start + maxSnippetLen);
      snippet = `${start > 0 ? '…' : ''}${source.slice(start, end)}${end < source.length ? '…' : ''}`;
    }
  }

  const re = new RegExp(escapeRegExp(keyword), 'gi');
  return snippet.replace(re, '<em>$&</em>');
}

@Injectable()
export class SearchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SearchService.name);
  private subClient: Redis | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly meiliSearchService: MeiliSearchService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.initRedisSubscriber();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subClient) {
      try {
        if (this.subClient.status !== 'end') {
          await this.subClient
            .unsubscribe('channel:doc:index', 'channel:doc:reset', 'channel:doc:acl_changed')
            .catch(() => {});
          this.subClient.disconnect();
        }
      } catch {}
      this.subClient = null;
    }
  }

  /**
   * 初始化 Redis 订阅者，监听文档索引、版本重置与 ACL 变更事件
   */
  public async initRedisSubscriber(): Promise<void> {
    if (!this.redisService) return;
    try {
      const baseClient = this.redisService.getClient();
      if (baseClient && typeof (baseClient as any).duplicate === 'function') {
        this.subClient = (baseClient as any).duplicate();
        this.subClient!.on('error', () => {});
        await this.subClient!.connect().catch(() => {});
        await this.subClient!
          .subscribe('channel:doc:index', 'channel:doc:reset', 'channel:doc:acl_changed')
          .catch(() => {});
        this.subClient!.on('message', async (channel: string, message: string) => {
          if (
            channel === 'channel:doc:index' ||
            channel === 'channel:doc:reset' ||
            channel === 'channel:doc:acl_changed'
          ) {
            try {
              const data = JSON.parse(message);
              if (Array.isArray(data?.affectedDocIds) && data.affectedDocIds.length > 0) {
                await this.syncDocuments(data.affectedDocIds);
              } else if (data?.docId) {
                await this.syncDocument(data.docId);
              }
            } catch (err) {
              this.logger.warn(
                `Failed to process ${channel} message: ${(err as any)?.message}`,
              );
            }
          }
        });
      }
    } catch (err) {
      this.logger.warn(
        `Failed to initialize Redis subscriber for search: ${(err as any)?.message}`,
      );
    }
  }

  private async loadTagIdsByDocIds(docs: any[]): Promise<Map<string, string[]>> {
    const tagIdsByDocId = new Map<string, string[]>();
    for (const doc of docs) {
      if (Array.isArray(doc.tags)) {
        tagIdsByDocId.set(
          doc.id,
          doc.tags.map((t: any) => t.tagId || t.id).filter(Boolean),
        );
      } else {
        tagIdsByDocId.set(doc.id, []);
      }
    }

    const docIds = docs.map((d) => d.id).filter(Boolean);
    if (docIds.length > 0 && typeof (this.prisma as any).relDocumentTag?.findMany === 'function') {
      const rels = await (this.prisma as any).relDocumentTag.findMany({
        where: { docId: { in: docIds } },
        select: { docId: true, tagId: true },
      });
      for (const rel of rels || []) {
        const list = tagIdsByDocId.get(rel.docId) ?? [];
        if (rel.tagId && !list.includes(rel.tagId)) {
          list.push(rel.tagId);
        }
        tagIdsByDocId.set(rel.docId, list);
      }
    }

    return tagIdsByDocId;
  }

  private async loadTagNamesByDocIds(
    docs: any[],
    tagIdsByDocId: Map<string, string[]>,
  ): Promise<Map<string, string[]>> {
    const tagNamesByDocId = new Map<string, string[]>();
    const allTagIds = new Set<string>();

    for (const doc of docs) {
      const names: string[] = [];
      if (Array.isArray(doc.tags)) {
        for (const t of doc.tags) {
          const name = t?.tag?.name || t?.name;
          if (typeof name === 'string' && name.trim() && !names.includes(name.trim())) {
            names.push(name.trim());
          }
        }
      }
      tagNamesByDocId.set(doc.id, names);
      for (const tid of tagIdsByDocId.get(doc.id) ?? []) {
        allTagIds.add(tid);
      }
    }

    if (allTagIds.size > 0 && typeof (this.prisma as any).tag?.findMany === 'function') {
      const tagRows = await (this.prisma as any).tag.findMany({
        where: { id: { in: Array.from(allTagIds) } },
        select: { id: true, name: true },
      });
      const nameById = new Map<string, string>();
      for (const row of tagRows || []) {
        if (row?.id && typeof row?.name === 'string' && row.name.trim()) {
          nameById.set(row.id, row.name.trim());
        }
      }
      for (const doc of docs) {
        const names = tagNamesByDocId.get(doc.id) ?? [];
        for (const tid of tagIdsByDocId.get(doc.id) ?? []) {
          const resolved = nameById.get(tid);
          if (resolved && !names.includes(resolved)) {
            names.push(resolved);
          }
        }
        tagNamesByDocId.set(doc.id, names);
      }
    }

    return tagNamesByDocId;
  }

  /**
   * 同步单篇文档至 Meilisearch 索引
   */
  async syncDocument(docId: string): Promise<void> {
    await this.syncDocuments([docId]);
  }

  /**
   * 批量同步多篇文档至 Meilisearch 索引（批量查询祖先链、标签与 ACL，避免 N+1，并纳入受限祖先创建者）。
   */
  async syncDocuments(docIds: string[]): Promise<void> {
    const uniqueDocIds = Array.from(new Set((docIds || []).filter(Boolean)));
    if (uniqueDocIds.length === 0) return;

    let docs: any[] = [];
    try {
      if (typeof this.prisma.document?.findMany === 'function') {
        docs = await this.prisma.document.findMany({
          where: { id: { in: uniqueDocIds } },
        });
      } else {
        for (const id of uniqueDocIds) {
          const found = await this.prisma.document.findUnique({ where: { id } });
          if (found) docs.push(found);
        }
      }
    } catch (err) {
      this.logger.warn(`Failed to load documents for search sync: ${(err as any)?.message}`);
      return;
    }

    const foundMap = new Map<string, any>(docs.map((d) => [d.id, d]));
    const deleteIds = uniqueDocIds.filter((id) => !foundMap.has(id));

    if (docs.length > 0) {
      const ancestorIdSet = new Set<string>();
      for (const doc of docs) {
        const pathIds = parseTreePathIds(doc.treePath, doc.id);
        for (const id of pathIds) {
          if (id !== doc.id) ancestorIdSet.add(id);
        }
      }

      const rawRestrictedAncestors =
        ancestorIdSet.size > 0 && typeof this.prisma.document?.findMany === 'function'
          ? await this.prisma.document.findMany({
              where: {
                id: { in: Array.from(ancestorIdSet) },
                isRestricted: true,
              },
              select: {
                id: true,
                workspaceId: true,
                isRestricted: true,
                createdBy: true,
              },
            })
          : [];

      const restrictedAncestors: PolicyDocumentNode[] = (rawRestrictedAncestors || []).map(
        (a: any) => ({
          id: a.id,
          workspaceId: a.workspaceId ?? '',
          isRestricted: a.isRestricted ?? true,
          createdBy: a.createdBy,
        }),
      );

      const boundaryDocIdSet = new Set<string>();
      for (const doc of docs) {
        if (doc.isRestricted) boundaryDocIdSet.add(doc.id);
      }
      for (const ancestor of restrictedAncestors) {
        boundaryDocIdSet.add(ancestor.id);
      }

      const aclEntries: PolicyAclEntry[] =
        boundaryDocIdSet.size > 0 && typeof this.prisma.documentAcl?.findMany === 'function'
          ? await this.prisma.documentAcl.findMany({
              where: { docId: { in: Array.from(boundaryDocIdSet) } },
              select: { docId: true, userId: true, permission: true },
            })
          : [];

      const tagIdsByDocId = await this.loadTagIdsByDocIds(docs);
      const tagNamesByDocId = await this.loadTagNamesByDocIds(docs, tagIdsByDocId);

      const records: DocumentSearchRecord[] = [];
      for (const doc of docs) {
        try {
          const visibility = resolveSearchVisibility(
            doc,
            restrictedAncestors,
            aclEntries,
          );
          records.push({
            id: doc.id,
            docId: doc.id,
            workspaceId: doc.workspaceId,
            title: doc.title,
            contentMd: doc.contentMd || '',
            isDeleted: Boolean(doc.isDeleted),
            isRestricted: visibility.isRestricted,
            allowedUserIds: visibility.allowedUserIds,
            tagIds: tagIdsByDocId.get(doc.id) ?? [],
            tagNames: tagNamesByDocId.get(doc.id) ?? [],
            isLocked: Boolean(doc.isLocked),
            createdBy: doc.createdBy || '',
            updatedAt: toIsoString(doc.updatedAt),
            updatedAtTs: toTimestampMs(doc.updatedAt),
          });
        } catch (err) {
          this.logger.warn(`Failed to prepare document ${doc.id} for sync: ${(err as any)?.message}`);
        }
      }

      try {
        if (records.length > 0) {
          await this.meiliSearchService.addOrUpdateDocuments(records);
        }
      } catch (err) {
        this.logger.warn(`Failed to batch sync documents to Meilisearch: ${(err as any)?.message}`);
      }
    }

    if (deleteIds.length > 0) {
      await this.deleteDocumentsIndex(deleteIds);
    }
  }

  /**
   * 从 Meilisearch 彻底移除文档索引
   */
  async deleteDocumentIndex(docId: string): Promise<void> {
    try {
      await this.meiliSearchService.deleteDocument(docId);
    } catch (err) {
      this.logger.warn(`Failed to delete document ${docId} from Meilisearch: ${(err as any)?.message}`);
    }
  }

  /**
   * 批量从 Meilisearch 彻底移除文档索引
   */
  async deleteDocumentsIndex(docIds: string[]): Promise<void> {
    if (!docIds || docIds.length === 0) return;
    try {
      await this.meiliSearchService.deleteDocuments(docIds);
    } catch (err) {
      this.logger.warn(`Failed to batch delete documents from Meilisearch: ${(err as any)?.message}`);
    }
  }

  private parseSearchCriteria(query: SearchQueryRequestDto): ParsedSearchCriteria {
    const keyword = query?.q ? query.q.trim() : '';
    const rawLimit = query?.limit !== undefined ? Number(query.limit) : 20;
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(Math.floor(rawLimit), 50)
        : 20;
    const oversampleLimit = Math.min(Math.max(limit * 3, limit + 10), 100);

    const tagId = query?.tagId?.trim() || undefined;
    const isLocked = typeof query?.isLocked === 'boolean' ? query.isLocked : undefined;
    const createdBy = query?.createdBy?.trim() || undefined;

    let updatedAfterDate: Date | undefined;
    let updatedAfterTs: number | undefined;
    if (query?.updatedAfter?.trim()) {
      const parsed = new Date(query.updatedAfter.trim());
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException('updatedAfter 必须为有效的 ISO-8601 日期');
      }
      updatedAfterDate = parsed;
      updatedAfterTs = parsed.getTime();
    }

    let updatedBeforeDate: Date | undefined;
    let updatedBeforeTs: number | undefined;
    if (query?.updatedBefore?.trim()) {
      const parsed = new Date(query.updatedBefore.trim());
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException('updatedBefore 必须为有效的 ISO-8601 日期');
      }
      updatedBeforeDate = parsed;
      updatedBeforeTs = parsed.getTime();
    }

    if (
      updatedAfterTs !== undefined &&
      updatedBeforeTs !== undefined &&
      updatedAfterTs > updatedBeforeTs
    ) {
      throw new BadRequestException('updatedAfter 不能晚于 updatedBefore');
    }

    const hasFilters = Boolean(
      tagId ||
        isLocked !== undefined ||
        createdBy ||
        updatedAfterDate ||
        updatedBeforeDate,
    );

    const sort: SearchSortOrder =
      query?.sort === 'updated_desc' || query?.sort === 'updated_asc'
        ? query.sort
        : 'relevance';

    return {
      keyword,
      limit,
      oversampleLimit,
      tagId,
      isLocked,
      createdBy,
      updatedAfterDate,
      updatedAfterTs,
      updatedBeforeDate,
      updatedBeforeTs,
      sort,
      hasFilters,
    };
  }

  private buildMeiliFilter(
    memberships: WorkspaceMembershipContext[],
    userId: string,
    criteria: ParsedSearchCriteria,
  ): string {
    const safeUserId = escapeMeiliFilterValue(userId);
    const clauses: string[] = [];

    if (memberships.length === 1) {
      const ws = memberships[0];
      const safeWsId = escapeMeiliFilterValue(ws.workspaceId);
      const isPrivileged = ws.role === UserRole.OWNER;
      clauses.push(`workspaceId = "${safeWsId}"`);
      clauses.push('isDeleted = false');
      if (!isPrivileged) {
        clauses.push(`(isRestricted = false OR allowedUserIds = "${safeUserId}")`);
      }
    } else {
      const quotedWsIds = memberships
        .map((m) => `"${escapeMeiliFilterValue(m.workspaceId)}"`)
        .join(', ');
      clauses.push(`workspaceId IN [${quotedWsIds}]`);
      clauses.push('isDeleted = false');

      const ownerWsIds = memberships
        .filter((m) => m.role === UserRole.OWNER)
        .map((m) => m.workspaceId);
      if (ownerWsIds.length === 0) {
        clauses.push(`(isRestricted = false OR allowedUserIds = "${safeUserId}")`);
      } else if (ownerWsIds.length < memberships.length) {
        const ownerClause = ownerWsIds
          .map((id) => `workspaceId = "${escapeMeiliFilterValue(id)}"`)
          .join(' OR ');
        clauses.push(
          `((${ownerClause}) OR isRestricted = false OR allowedUserIds = "${safeUserId}")`,
        );
      }
    }

    if (criteria.tagId) {
      clauses.push(`tagIds = "${escapeMeiliFilterValue(criteria.tagId)}"`);
    }
    if (criteria.isLocked !== undefined) {
      clauses.push(`isLocked = ${criteria.isLocked ? 'true' : 'false'}`);
    }
    if (criteria.createdBy) {
      clauses.push(`createdBy = "${escapeMeiliFilterValue(criteria.createdBy)}"`);
    }
    if (criteria.updatedAfterTs !== undefined) {
      clauses.push(`updatedAtTs >= ${criteria.updatedAfterTs}`);
    }
    if (criteria.updatedBeforeTs !== undefined) {
      clauses.push(`updatedAtTs <= ${criteria.updatedBeforeTs}`);
    }

    return clauses.join(' AND ');
  }

  private matchesDbFilters(
    dbDoc: any,
    docTagIds: string[],
    criteria: ParsedSearchCriteria,
  ): boolean {
    if (!dbDoc || dbDoc.isDeleted) return false;
    if (criteria.tagId && !docTagIds.includes(criteria.tagId)) return false;
    if (criteria.isLocked !== undefined && Boolean(dbDoc.isLocked) !== criteria.isLocked) {
      return false;
    }
    if (criteria.createdBy && dbDoc.createdBy !== criteria.createdBy) return false;

    const updatedMs = toTimestampMs(dbDoc.updatedAt);
    if (criteria.updatedAfterTs !== undefined && updatedMs < criteria.updatedAfterTs) {
      return false;
    }
    if (criteria.updatedBeforeTs !== undefined && updatedMs > criteria.updatedBeforeTs) {
      return false;
    }
    return true;
  }

  private buildDbFilterFields(criteria: ParsedSearchCriteria): Record<string, any> {
    const fields: Record<string, any> = {};
    if (criteria.isLocked !== undefined) {
      fields.isLocked = criteria.isLocked;
    }
    if (criteria.createdBy) {
      fields.createdBy = criteria.createdBy;
    }
    if (criteria.updatedAfterDate || criteria.updatedBeforeDate) {
      fields.updatedAt = {
        ...(criteria.updatedAfterDate ? { gte: criteria.updatedAfterDate } : {}),
        ...(criteria.updatedBeforeDate ? { lte: criteria.updatedBeforeDate } : {}),
      };
    }
    if (criteria.tagId) {
      fields.tags = { some: { tagId: criteria.tagId } };
    }
    return fields;
  }

  private async filterAuthorizedDocuments(
    dbDocs: any[],
    userId: string,
    membershipByWsId: Map<string, WorkspaceMembershipContext>,
  ): Promise<Set<string>> {
    const allowedDocIds = new Set<string>();
    const nonOwnerDocs = dbDocs.filter((d) => {
      const m = membershipByWsId.get(d.workspaceId);
      return m && m.role !== UserRole.OWNER;
    });

    for (const d of dbDocs) {
      const m = membershipByWsId.get(d.workspaceId);
      if (m && m.role === UserRole.OWNER) {
        allowedDocIds.add(d.id);
      }
    }

    if (nonOwnerDocs.length === 0) {
      return allowedDocIds;
    }

    const canBatchAcl =
      typeof this.prisma.document?.findMany === 'function' &&
      typeof this.prisma.documentAcl?.findMany === 'function';

    if (canBatchAcl) {
      const allPathIds = new Set<string>();
      for (const dbDoc of nonOwnerDocs) {
        for (const id of parseTreePathIds(dbDoc.treePath, dbDoc.id)) {
          allPathIds.add(id);
        }
      }
      const rawRestricted = await this.prisma.document.findMany({
        where: {
          id: { in: Array.from(allPathIds) },
          isRestricted: true,
        },
        select: {
          id: true,
          workspaceId: true,
          parentId: true,
          treePath: true,
          isDeleted: true,
          isRestricted: true,
          createdBy: true,
        },
      });
      const restrictedAncestors: PolicyDocumentNode[] = (rawRestricted || []).map(
        (a: any) => ({
          id: a.id,
          workspaceId: a.workspaceId ?? '',
          parentId: a.parentId,
          treePath: a.treePath,
          isDeleted: a.isDeleted,
          isRestricted: a.isRestricted ?? true,
          createdBy: a.createdBy,
        }),
      );
      const targetAclIds = Array.from(
        new Set([
          ...nonOwnerDocs.map((d: any) => d.id),
          ...restrictedAncestors.map((a) => a.id),
        ]),
      );
      const foundAcls = await this.prisma.documentAcl.findMany({
        where: {
          docId: { in: targetAclIds },
          userId,
        },
      });
      const userAcls: PolicyAclEntry[] = (foundAcls || []).map((a: any) => ({
        docId: a.docId,
        userId: a.userId ?? userId,
        permission: a.permission,
      }));

      for (const dbDoc of nonOwnerDocs) {
        const membership = membershipByWsId.get(dbDoc.workspaceId);
        if (!membership) continue;
        const perm = resolveDocumentAccess({
          doc: dbDoc,
          ancestors: restrictedAncestors,
          workspaceMember: membership,
          aclEntries: userAcls,
          userId,
        }).permission;
        if (perm !== DocPermission.NONE && (perm as string) !== 'NONE') {
          allowedDocIds.add(dbDoc.id);
        }
      }
      return allowedDocIds;
    }

    for (const dbDoc of nonOwnerDocs) {
      const perm = await this.permissionGuard.resolveEffectivePermission(dbDoc, { userId });
      if (perm !== DocPermission.NONE && (perm as string) !== 'NONE') {
        allowedDocIds.add(dbDoc.id);
      }
    }
    return allowedDocIds;
  }

  private toSearchResultItem(
    dbDoc: any,
    tagIds: string[],
    workspaceNameMap: Map<string, string>,
    highlightedTitle: string,
    highlightedContent: string,
  ): SearchResultItem {
    return {
      docId: dbDoc.id,
      workspaceId: dbDoc.workspaceId,
      workspaceName: workspaceNameMap.get(dbDoc.workspaceId) ?? '',
      title: dbDoc.title,
      highlightedTitle,
      highlightedContent,
      isLocked: Boolean(dbDoc.isLocked),
      tagIds,
      createdBy: dbDoc.createdBy ?? '',
      treePath: dbDoc.treePath ?? '',
      reviewAt: dbDoc.reviewAt ? toIsoString(dbDoc.reviewAt) : null,
      updatedAt: toIsoString(dbDoc.updatedAt),
    };
  }

  private async fallbackPrismaSearch(
    userId: string,
    memberships: WorkspaceMembershipContext[],
    workspaceNameMap: Map<string, string>,
    criteria: ParsedSearchCriteria,
    singleWsId?: string,
  ): Promise<SearchResultItem[]> {
    const wsIds = memberships.map((m) => m.workspaceId);
    const membershipByWsId = new Map(memberships.map((m) => [m.workspaceId, m]));

    const where: any = {
      workspaceId: singleWsId ?? { in: wsIds },
      isDeleted: false,
      ...this.buildDbFilterFields(criteria),
    };

    if (criteria.keyword) {
      where.OR = [
        { title: { contains: criteria.keyword, mode: 'insensitive' } },
        { contentMd: { contains: criteria.keyword, mode: 'insensitive' } },
        {
          tags: {
            some: {
              tag: {
                name: { contains: criteria.keyword, mode: 'insensitive' },
              },
            },
          },
        },
      ];
    }

    const rawDocs = await this.prisma.document.findMany({
      where,
      orderBy: {
        updatedAt: criteria.sort === 'updated_asc' ? 'asc' : 'desc',
      },
      take: criteria.oversampleLimit,
    });

    if (!rawDocs || rawDocs.length === 0) {
      return [];
    }

    const tagIdsByDocId = await this.loadTagIdsByDocIds(rawDocs);
    const tagNamesByDocId = criteria.keyword
      ? await this.loadTagNamesByDocIds(rawDocs, tagIdsByDocId)
      : new Map<string, string[]>();
    const wsIdSet = new Set(wsIds);
    const keywordLower = criteria.keyword.toLowerCase();

    const filteredDocs = rawDocs.filter((doc: any) => {
      if (!wsIdSet.has(doc.workspaceId)) return false;
      const docTagIds = tagIdsByDocId.get(doc.id) ?? [];
      if (!this.matchesDbFilters(doc, docTagIds, criteria)) return false;
      if (keywordLower) {
        const titleMatch = (doc.title || '').toLowerCase().includes(keywordLower);
        const contentMatch = (doc.contentMd || '').toLowerCase().includes(keywordLower);
        const tagMatch = (tagNamesByDocId.get(doc.id) ?? []).some((name) =>
          name.toLowerCase().includes(keywordLower),
        );
        if (!titleMatch && !contentMatch && !tagMatch) return false;
      }
      return true;
    });

    if (filteredDocs.length === 0) {
      return [];
    }

    if (criteria.sort === 'updated_desc') {
      filteredDocs.sort((a: any, b: any) => toTimestampMs(b.updatedAt) - toTimestampMs(a.updatedAt));
    } else if (criteria.sort === 'updated_asc') {
      filteredDocs.sort((a: any, b: any) => toTimestampMs(a.updatedAt) - toTimestampMs(b.updatedAt));
    }

    const allowedDocIds = await this.filterAuthorizedDocuments(
      filteredDocs,
      userId,
      membershipByWsId,
    );

    const results: SearchResultItem[] = [];
    for (const dbDoc of filteredDocs) {
      if (results.length >= criteria.limit) break;
      if (!allowedDocIds.has(dbDoc.id)) continue;

      results.push(
        this.toSearchResultItem(
          dbDoc,
          tagIdsByDocId.get(dbDoc.id) ?? [],
          workspaceNameMap,
          highlightText(dbDoc.title || '', criteria.keyword),
          highlightText(dbDoc.contentMd || '', criteria.keyword, 120),
        ),
      );
    }

    return results;
  }

  private async executeSearch(
    userId: string,
    memberships: WorkspaceMembershipContext[],
    workspaceNameMap: Map<string, string>,
    criteria: ParsedSearchCriteria,
    singleWsId?: string,
  ): Promise<SearchResultItem[]> {
    if (!criteria.keyword && !criteria.hasFilters) {
      return [];
    }
    if (memberships.length === 0) {
      return [];
    }

    const wsIds = memberships.map((m) => m.workspaceId);
    const membershipByWsId = new Map(memberships.map((m) => [m.workspaceId, m]));
    const filter = this.buildMeiliFilter(memberships, userId, criteria);

    let searchResult: { hits: any[] };
    try {
      const sort =
        criteria.sort === 'updated_desc'
          ? ['updatedAtTs:desc']
          : criteria.sort === 'updated_asc'
            ? ['updatedAtTs:asc']
            : undefined;
      searchResult = await this.meiliSearchService.search(criteria.keyword, {
        filter,
        ...(sort ? { sort } : {}),
        attributesToHighlight: ['title', 'contentMd'],
        attributesToCrop: ['contentMd'],
        cropLength: 30,
        cropMarker: '…',
        highlightPreTag: '<em>',
        highlightPostTag: '</em>',
        limit: criteria.oversampleLimit,
      });
    } catch (err) {
      this.logger.warn(
        `Meilisearch query failed, falling back to PostgreSQL: ${(err as any)?.message}`,
      );
      return this.fallbackPrismaSearch(
        userId,
        memberships,
        workspaceNameMap,
        criteria,
        singleWsId,
      );
    }

    const hits = searchResult.hits || [];
    if (hits.length === 0) {
      return [];
    }

    const docIds = hits
      .map((h: any) => h.id || h.docId)
      .filter((id: any) => typeof id === 'string');

    const dbDocs = await this.prisma.document.findMany({
      where: {
        id: { in: docIds },
        workspaceId: singleWsId ?? { in: wsIds },
        isDeleted: false,
        ...this.buildDbFilterFields(criteria),
      },
    });

    const tagIdsByDocId = await this.loadTagIdsByDocIds(dbDocs);
    const wsIdSet = new Set(wsIds);

    const validDocs = dbDocs.filter((doc: any) => {
      if (!wsIdSet.has(doc.workspaceId)) return false;
      const docTagIds = tagIdsByDocId.get(doc.id) ?? [];
      return this.matchesDbFilters(doc, docTagIds, criteria);
    });

    const dbDocMap = new Map<string, any>(validDocs.map((d: any) => [d.id, d]));
    const allowedDocIds = await this.filterAuthorizedDocuments(
      validDocs,
      userId,
      membershipByWsId,
    );

    const results: SearchResultItem[] = [];

    for (const hit of hits) {
      if (results.length >= criteria.limit) break;
      const docId = hit.id || hit.docId;
      const dbDoc = dbDocMap.get(docId);
      if (!dbDoc || !allowedDocIds.has(dbDoc.id)) continue;

      const highlightedTitle = hit._formatted?.title || hit.title || dbDoc.title;
      const highlightedContent =
        hit._formatted?.contentMd ?? hit.contentMd ?? dbDoc.contentMd ?? '';

      results.push(
        this.toSearchResultItem(
          dbDoc,
          tagIdsByDocId.get(dbDoc.id) ?? [],
          workspaceNameMap,
          highlightedTitle,
          highlightedContent,
        ),
      );
    }

    return results;
  }

  /**
   * 工作空间全文与多维过滤检索。使用超采样拉取后按主库实时三层权限批量二次过滤，并在 Meilisearch 不可用时降级到 PostgreSQL。
   */
  async search(
    wsId: string,
    userId: string,
    query: SearchQueryRequestDto,
  ): Promise<SearchResultItem[]> {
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
          userId,
        },
      },
    });
    if (!membership) {
      throw new ForbiddenException('您不是该工作空间的成员，无权检索文档');
    }

    const criteria = this.parseSearchCriteria(query);
    const workspaceNameMap = new Map<string, string>([[wsId, workspace.name]]);

    return this.executeSearch(
      userId,
      [{ workspaceId: wsId, role: membership.role }],
      workspaceNameMap,
      criteria,
      wsId,
    );
  }

  /**
   * 跨工作空间检索：聚合当前用户所属的全部工作空间，逐文档校验三层权限边界并透出所属空间信息。
   */
  async searchAcrossWorkspaces(
    userId: string,
    query: SearchQueryRequestDto,
  ): Promise<SearchResultItem[]> {
    const criteria = this.parseSearchCriteria(query);
    if (!criteria.keyword && !criteria.hasFilters) {
      return [];
    }

    const rawMemberships = await this.prisma.workspaceMember.findMany({
      where: { userId },
      include: {
        workspace: {
          select: { id: true, name: true },
        },
      },
    });

    if (!rawMemberships || rawMemberships.length === 0) {
      return [];
    }

    const memberships: WorkspaceMembershipContext[] = rawMemberships.map((m: any) => ({
      workspaceId: m.workspaceId,
      role: m.role,
    }));

    const workspaceNameMap = new Map<string, string>();
    const missingWsIds: string[] = [];
    for (const m of rawMemberships as any[]) {
      if (m.workspace?.name) {
        workspaceNameMap.set(m.workspaceId, m.workspace.name);
      } else {
        missingWsIds.push(m.workspaceId);
      }
    }

    if (missingWsIds.length > 0 && typeof this.prisma.workspace?.findMany === 'function') {
      const workspaces = await this.prisma.workspace.findMany({
        where: { id: { in: missingWsIds } },
        select: { id: true, name: true },
      });
      for (const ws of workspaces || []) {
        workspaceNameMap.set(ws.id, ws.name);
      }
    }

    return this.executeSearch(userId, memberships, workspaceNameMap, criteria);
  }
}
