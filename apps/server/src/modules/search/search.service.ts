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
  SearchResultItem,
  UserRole,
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
          await this.subClient.unsubscribe('channel:doc:index', 'channel:doc:reset').catch(() => {});
          this.subClient.disconnect();
        }
      } catch {}
      this.subClient = null;
    }
  }

  /**
   * 初始化 Redis 订阅者，监听 channel:doc:index 与 channel:doc:reset 异步索引同步广播
   */
  public async initRedisSubscriber(): Promise<void> {
    if (!this.redisService) return;
    try {
      const baseClient = this.redisService.getClient();
      if (baseClient && typeof (baseClient as any).duplicate === 'function') {
        this.subClient = (baseClient as any).duplicate();
        this.subClient!.on('error', () => {});
        await this.subClient!.connect().catch(() => {});
        await this.subClient!.subscribe('channel:doc:index', 'channel:doc:reset').catch(() => {});
        this.subClient!.on('message', async (channel: string, message: string) => {
          if (channel === 'channel:doc:index' || channel === 'channel:doc:reset') {
            try {
              const data = JSON.parse(message);
              if (data?.docId) {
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
   * 批量同步多篇文档至 Meilisearch 索引 (单次批量下发，降低网络开销)
   */
  async syncDocuments(docIds: string[]): Promise<void> {
    if (!docIds || docIds.length === 0) return;
    const records: DocumentSearchRecord[] = [];
    const deleteIds: string[] = [];

    for (const docId of docIds) {
      try {
        const doc = await this.prisma.document.findUnique({
          where: { id: docId },
        });

        if (!doc) {
          deleteIds.push(docId);
          continue;
        }

        // 计算当前文档或祖先节点的有效隔离白名单
        let isRestricted = doc.isRestricted;
        let allowedUserIds: string[] = [];

        if (isRestricted) {
          const acls = await this.prisma.documentAcl.findMany({
            where: { docId: doc.id },
            select: { userId: true },
          });
          allowedUserIds = Array.from(new Set([...acls.map((a: any) => a.userId), doc.createdBy].filter(Boolean)));
        } else {
          // 自底向上回溯祖先链，检查是否继承祖先的树形隔离
          const pathIds = doc.treePath
            ? doc.treePath.split('/').filter(Boolean)
            : [];
          const ancestorIds = pathIds.filter((id: string) => id !== doc.id);

          if (ancestorIds.length > 0) {
            const restrictedAncestors = await this.prisma.document.findMany({
              where: {
                id: { in: ancestorIds },
                isRestricted: true,
              },
              select: { id: true },
            });

            if (restrictedAncestors.length > 0) {
              const restrictedSet = new Set(
                restrictedAncestors.map((a: any) => a.id),
              );
              const nearestRestrictedId = [...ancestorIds]
                .reverse()
                .find((id) => restrictedSet.has(id));

              if (nearestRestrictedId) {
                isRestricted = true;
                const acls = await this.prisma.documentAcl.findMany({
                  where: { docId: nearestRestrictedId },
                  select: { userId: true },
                });
                allowedUserIds = acls.map((a: any) => a.userId);
              }
            }
          }
        }

        records.push({
          id: doc.id,
          docId: doc.id,
          workspaceId: doc.workspaceId,
          title: doc.title,
          contentMd: doc.contentMd || '',
          isDeleted: doc.isDeleted,
          isRestricted,
          allowedUserIds,
          updatedAt:
            typeof doc.updatedAt?.toISOString === 'function'
              ? doc.updatedAt.toISOString()
              : new Date(doc.updatedAt).toISOString(),
        });
      } catch (err) {
        this.logger.warn(`Failed to process document ${docId} for sync: ${(err as any)?.message}`);
      }
    }

    try {
      if (records.length > 0) {
        await this.meiliSearchService.addOrUpdateDocuments(records);
      }
      if (deleteIds.length > 0) {
        await this.meiliSearchService.deleteDocuments(deleteIds);
      }
    } catch (err) {
      this.logger.warn(`Failed to batch sync documents to Meilisearch: ${(err as any)?.message}`);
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
   * 工作空间全文检索。结合搜索引擎分词索引与主库实时权限二次过滤。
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

    // 普通成员仅能检索公开文档或被授予白名单的受限文档
    const isPrivileged =
      membership.role === UserRole.OWNER;

    const safeWsId = wsId.replace(/"/g, '\\"');
    const safeUserId = userId.replace(/"/g, '\\"');

    let filter: string;
    if (isPrivileged) {
      filter = `workspaceId = "${safeWsId}" AND isDeleted = false`;
    } else {
      filter = `workspaceId = "${safeWsId}" AND isDeleted = false AND (isRestricted = false OR allowedUserIds = "${safeUserId}")`;
    }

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
        limit,
      });
    } catch (err) {
      this.logger.error(`Meilisearch query failed: ${(err as any)?.message}`);
      // 检索引擎故障时降级返回空列表，避免阻断只读调用链路
      return [];
    }

    const hits = searchResult.hits || [];
    if (hits.length === 0) {
      return [];
    }

    // 结合主库实时状态校验，过滤搜索引擎异步索引延迟导致的脏数据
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
    const results: SearchResultItem[] = [];

    for (const hit of hits) {
      const docId = hit.id || hit.docId;
      const dbDoc = dbDocMap.get(docId);
      if (!dbDoc) {
        // 过滤主库已删除或失效记录
        continue;
      }

      if (!isPrivileged) {
        const perm = await this.permissionGuard.resolveEffectivePermission(
          dbDoc,
          { userId },
        );
        if (perm === DocPermission.NONE || (perm as string) === 'NONE') {
          // 过滤主库权限已被实时吊销的文档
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
