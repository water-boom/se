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

  /**
   * 同步单篇文档至 Meilisearch 索引
   */
  async syncDocument(docId: string): Promise<void> {
    await this.syncDocuments([docId]);
  }

  /**
   * 批量同步多篇文档至 Meilisearch 索引（批量查询祖先链与 ACL，避免 N+1，并纳入受限祖先创建者）。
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
            isDeleted: doc.isDeleted,
            isRestricted: visibility.isRestricted,
            allowedUserIds: visibility.allowedUserIds,
            updatedAt:
              typeof doc.updatedAt?.toISOString === 'function'
                ? doc.updatedAt.toISOString()
                : new Date(doc.updatedAt).toISOString(),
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

  /**
   * 工作空间全文检索。使用超采样拉取后按主库实时三层权限批量二次过滤，避免脏索引漏召回或越权泄漏。
   */
  async search(
    wsId: string,
    userId: string,
    query: SearchQueryRequestDto,
  ): Promise<SearchResultItem[]> {
    const keyword = query.q ? query.q.trim() : '';
    if (!keyword) {
      throw new BadRequestException('检索关键词不能为空');
    }
    const limit = query.limit && query.limit > 0 ? Math.min(query.limit, 100) : 20;
    const oversampleLimit = Math.min(Math.max(limit * 3, limit + 10), 100);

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

    const isPrivileged = membership.role === UserRole.OWNER;

    const safeWsId = wsId.replace(/"/g, '\\"');
    const safeUserId = userId.replace(/"/g, '\\"');

    const filter = isPrivileged
      ? `workspaceId = "${safeWsId}" AND isDeleted = false`
      : `workspaceId = "${safeWsId}" AND isDeleted = false AND (isRestricted = false OR allowedUserIds = "${safeUserId}")`;

    let searchResult: { hits: any[] };
    try {
      searchResult = await this.meiliSearchService.search(keyword, {
        filter,
        attributesToHighlight: ['title', 'contentMd'],
        attributesToCrop: ['contentMd'],
        cropLength: 30,
        cropMarker: '…',
        highlightPreTag: '<em>',
        highlightPostTag: '</em>',
        limit: oversampleLimit,
      });
    } catch (err) {
      this.logger.error(`Meilisearch query failed: ${(err as any)?.message}`);
      return [];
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
        workspaceId: wsId,
        isDeleted: false,
      },
    });

    const dbDocMap = new Map<string, any>(dbDocs.map((d: any) => [d.id, d]));

    let restrictedAncestors: PolicyDocumentNode[] = [];
    let userAcls: PolicyAclEntry[] = [];
    const canBatchAcl =
      !isPrivileged &&
      dbDocs.length > 0 &&
      typeof this.prisma.document?.findMany === 'function' &&
      typeof this.prisma.documentAcl?.findMany === 'function';

    if (canBatchAcl) {
      const allPathIds = new Set<string>();
      for (const dbDoc of dbDocs) {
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
      restrictedAncestors = (rawRestricted || []).map((a: any) => ({
        id: a.id,
        workspaceId: a.workspaceId ?? wsId,
        parentId: a.parentId,
        treePath: a.treePath,
        isDeleted: a.isDeleted,
        isRestricted: a.isRestricted ?? true,
        createdBy: a.createdBy,
      }));
      const targetAclIds = Array.from(
        new Set([...dbDocs.map((d: any) => d.id), ...restrictedAncestors.map((a) => a.id)]),
      );
      const foundAcls = await this.prisma.documentAcl.findMany({
        where: {
          docId: { in: targetAclIds },
          userId,
        },
      });
      userAcls = (foundAcls || []).map((a: any) => ({
        docId: a.docId,
        userId: a.userId ?? userId,
        permission: a.permission,
      }));
    }

    const results: SearchResultItem[] = [];

    for (const hit of hits) {
      if (results.length >= limit) break;
      const docId = hit.id || hit.docId;
      const dbDoc = dbDocMap.get(docId);
      if (!dbDoc) continue;

      if (!isPrivileged) {
        const perm = canBatchAcl
          ? resolveDocumentAccess({
              doc: dbDoc,
              ancestors: restrictedAncestors,
              workspaceMember: membership,
              aclEntries: userAcls,
              userId,
            }).permission
          : await this.permissionGuard.resolveEffectivePermission(dbDoc, { userId });
        if (perm === DocPermission.NONE || (perm as string) === 'NONE') {
          continue;
        }
      }

      const highlightedTitle = hit._formatted?.title || hit.title || dbDoc.title;
      const highlightedContent =
        hit._formatted?.contentMd ?? hit.contentMd ?? dbDoc.contentMd ?? '';

      results.push({
        docId: dbDoc.id,
        title: dbDoc.title,
        highlightedTitle,
        highlightedContent,
        updatedAt:
          typeof dbDoc.updatedAt?.toISOString === 'function'
            ? dbDoc.updatedAt.toISOString()
            : new Date(dbDoc.updatedAt).toISOString(),
      });
    }

    return results;
  }
}
