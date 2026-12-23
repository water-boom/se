import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocPermission, UserRole } from '@syncnote/shared';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';
import { MeiliSearchService } from '../../src/modules/search/meilisearch.service';
import { SearchService } from '../../src/modules/search/search.service';
import { SearchController } from '../../src/modules/search/search.controller';

describe('Task-22: Meilisearch Chinese Full-Text Search & ACL Security Filtering (search.spec.ts)', () => {
  let searchService: SearchService;
  let meiliSearchService: MeiliSearchService;
  let searchController: SearchController;
  let permissionGuard: DocumentPermissionGuard;

  // In-memory test databases
  const workspaceDb = new Map<string, any>();
  const workspaceMemberDb = new Map<string, any>();
  const documentDb = new Map<string, any>();
  const documentAclDb = new Map<string, any>();
  const meiliIndexDb = new Map<string, any>();

  let mockPrisma: any;
  let mockRedis: any;
  let mockMeiliClient: any;
  let mockIndex: any;

  beforeEach(async () => {
    workspaceDb.clear();
    workspaceMemberDb.clear();
    documentDb.clear();
    documentAclDb.clear();
    meiliIndexDb.clear();

    // 1. Seed Workspaces
    workspaceDb.set('ws-1', {
      id: 'ws-1',
      name: '核心研发空间',
      ownerId: 'user-owner',
    });

    // 2. Seed Members
    workspaceMemberDb.set('ws-1_user-owner', {
      workspaceId: 'ws-1',
      userId: 'user-owner',
      role: UserRole.OWNER,
    });
    workspaceMemberDb.set('ws-1_user-admin', {
      workspaceId: 'ws-1',
      userId: 'user-admin',
      role: UserRole.ADMIN,
    });
    workspaceMemberDb.set('ws-1_user-editor', {
      workspaceId: 'ws-1',
      userId: 'user-editor',
      role: UserRole.EDITOR,
    });
    workspaceMemberDb.set('ws-1_user-viewer', {
      workspaceId: 'ws-1',
      userId: 'user-viewer',
      role: UserRole.VIEWER,
    });
    workspaceMemberDb.set('ws-1_user-stranger', {
      workspaceId: 'ws-1',
      userId: 'user-stranger',
      role: UserRole.VIEWER,
    });

    // 3. Seed Documents in DB
    // 3.1 Public document
    documentDb.set('doc-public-1', {
      id: 'doc-public-1',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-public-1/',
      title: '分布式高并发系统架构指南',
      contentMd: '# 分布式架构\n本文档详细阐述基于 CRDT 与 Raft 的分布式协同与存储设计规范。',
      isDeleted: false,
      isRestricted: false,
      updatedAt: new Date('2026-11-01T10:00:00Z'),
    });

    // 3.2 Restricted document with explicit ACL for user-editor
    documentDb.set('doc-restricted-1', {
      id: 'doc-restricted-1',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-restricted-1/',
      title: '2026 商业核心机密规划',
      contentMd: '包含 Q4 核心财务指标预测与分布式战略布局。',
      isDeleted: false,
      isRestricted: true,
      updatedAt: new Date('2026-11-02T10:00:00Z'),
    });
    documentAclDb.set('doc-restricted-1_user-editor', {
      docId: 'doc-restricted-1',
      userId: 'user-editor',
      permission: 'EDIT',
    });

    // 3.3 Child document inheriting restriction from doc-restricted-1
    documentDb.set('doc-child-restricted', {
      id: 'doc-child-restricted',
      workspaceId: 'ws-1',
      parentId: 'doc-restricted-1',
      treePath: '/doc-restricted-1/doc-child-restricted/',
      title: '子页面：绝密技术审计报告',
      contentMd: '分布式底层安全审计与风险漏洞评估。',
      isDeleted: false,
      isRestricted: false, // inherits restriction from parent
      updatedAt: new Date('2026-11-03T10:00:00Z'),
    });

    // 3.4 Soft-deleted document
    documentDb.set('doc-trash-1', {
      id: 'doc-trash-1',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-trash-1/',
      title: '已废弃的旧版分布式设计稿',
      contentMd: '该设计已被软删除放入回收站，不应在检索中透出。',
      isDeleted: true,
      isRestricted: false,
      updatedAt: new Date('2026-10-01T10:00:00Z'),
    });

    // Mock Prisma
    mockPrisma = {
      workspace: {
        findUnique: jest.fn(async ({ where }: any) => {
          return workspaceDb.get(where.id) || null;
        }),
      },
      workspaceMember: {
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`;
          return workspaceMemberDb.get(key) || null;
        }),
      },
      document: {
        findUnique: jest.fn(async ({ where }: any) => {
          return documentDb.get(where.id) || null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          let list = Array.from(documentDb.values());
          if (where.id?.in) {
            const inSet = new Set(where.id.in);
            list = list.filter((d) => inSet.has(d.id));
          }
          if (where.workspaceId) {
            list = list.filter((d) => d.workspaceId === where.workspaceId);
          }
          if (where.isDeleted !== undefined) {
            list = list.filter((d) => d.isDeleted === where.isDeleted);
          }
          if (where.isRestricted !== undefined) {
            list = list.filter((d) => d.isRestricted === where.isRestricted);
          }
          return list;
        }),
      },
      documentAcl: {
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.docId_userId.docId}_${where.docId_userId.userId}`;
          return documentAclDb.get(key) || null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          let list = Array.from(documentAclDb.values());
          if (where.docId) {
            if (typeof where.docId === 'string') {
              list = list.filter((a) => a.docId === where.docId);
            } else if (where.docId.in) {
              const inSet = new Set(where.docId.in);
              list = list.filter((a) => inSet.has(a.docId));
            }
          }
          if (where.userId) {
            list = list.filter((a) => a.userId === where.userId);
          }
          return list;
        }),
      },
    };

    // Mock Meilisearch Index implementation simulating search and highlighting
    mockIndex = {
      updateSettings: jest.fn(async (_settings: any) => ({ taskUid: 1 })),
      addDocuments: jest.fn(async (docs: any[], _options?: any) => {
        for (const doc of docs) {
          meiliIndexDb.set(doc.id, { ...doc });
        }
        return { taskUid: 2 };
      }),
      deleteDocument: jest.fn(async (id: string) => {
        meiliIndexDb.delete(id);
        return { taskUid: 3 };
      }),
      deleteDocuments: jest.fn(async (ids: string[]) => {
        for (const id of ids) {
          meiliIndexDb.delete(id);
        }
        return { taskUid: 4 };
      }),
      search: jest.fn(async (query: string, searchParams?: any) => {
        const filterStr: string = searchParams?.filter || '';
        const limit: number = searchParams?.limit || 20;
        const preTag = searchParams?.highlightPreTag || '<em>';
        const postTag = searchParams?.highlightPostTag || '</em>';

        const hits: any[] = [];

        for (const doc of meiliIndexDb.values()) {
          // 1. Evaluate filter
          // Filter format 1: workspaceId = "ws-1" AND isDeleted = false
          // Filter format 2: workspaceId = "ws-1" AND isDeleted = false AND (isRestricted = false OR allowedUserIds = "user-editor")
          const wsMatch = filterStr.match(/workspaceId\s*=\s*"([^"]+)"/);
          if (wsMatch && doc.workspaceId !== wsMatch[1]) continue;

          if (filterStr.includes('isDeleted = false') && doc.isDeleted) continue;
          if (filterStr.includes('isDeleted = true') && !doc.isDeleted) continue;

          if (filterStr.includes('isRestricted = false OR allowedUserIds = "')) {
            const userMatch = filterStr.match(/allowedUserIds\s*=\s*"([^"]+)"/);
            const targetUserId = userMatch ? userMatch[1] : '';
            const isAllowed =
              !doc.isRestricted ||
              (Array.isArray(doc.allowedUserIds) && doc.allowedUserIds.includes(targetUserId));
            if (!isAllowed) continue;
          }

          // 2. Keyword match against title and contentMd
          const title = doc.title || '';
          const content = doc.contentMd || '';
          const queryLower = query.toLowerCase();

          const titleMatched = title.toLowerCase().includes(queryLower);
          const contentMatched = content.toLowerCase().includes(queryLower);

          if (!titleMatched && !contentMatched) continue;

          // 3. Highlight formatting
          const highlightedTitle = titleMatched
            ? title.replace(new RegExp(query, 'gi'), `${preTag}$&${postTag}`)
            : title;
          const highlightedContent = contentMatched
            ? content.replace(new RegExp(query, 'gi'), `${preTag}$&${postTag}`)
            : content;

          hits.push({
            ...doc,
            _formatted: {
              ...doc,
              title: highlightedTitle,
              contentMd: highlightedContent,
            },
          });

          if (hits.length >= limit) break;
        }

        return { hits };
      }),
    };

    mockMeiliClient = {
      index: jest.fn(() => mockIndex),
    };

    // Mock Redis
    const redisHandlers: Array<(ch: string, msg: string) => Promise<void>> = [];
    mockRedis = {
      getClient: jest.fn(() => ({
        duplicate: () => ({
          status: 'ready',
          on: (event: string, handler: any) => {
            if (event === 'message') {
              redisHandlers.push(handler);
            }
          },
          connect: jest.fn(async () => {}),
          subscribe: jest.fn(async () => {}),
          unsubscribe: jest.fn(async () => {}),
          disconnect: jest.fn(() => {}),
        }),
      })),
      triggerMessage: async (channel: string, message: string) => {
        for (const h of redisHandlers) {
          await h(channel, message);
        }
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SearchController],
      providers: [
        SearchService,
        MeiliSearchService,
        DocumentPermissionGuard,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => {
              if (key === 'MEILI_HOST') return 'http://localhost:7700';
              if (key === 'MEILI_MASTER_KEY') return 'test_master_key';
              return null;
            },
          },
        },
        {
          provide: RedisService,
          useValue: mockRedis,
        },
      ],
    }).compile();

    searchService = module.get<SearchService>(SearchService);
    meiliSearchService = module.get<MeiliSearchService>(MeiliSearchService);
    searchController = module.get<SearchController>(SearchController);
    permissionGuard = module.get<DocumentPermissionGuard>(DocumentPermissionGuard);

    // Inject our in-memory mock client into MeiliSearchService
    meiliSearchService.setClient(mockMeiliClient);

    // Initialize Redis subscription for index syncing
    await searchService.initRedisSubscriber();

    // Initial sync of seeded documents to mock Meilisearch
    await searchService.syncDocument('doc-public-1');
    await searchService.syncDocument('doc-restricted-1');
    await searchService.syncDocument('doc-child-restricted');
    await searchService.syncDocument('doc-trash-1');
  });

  describe('1. MeiliSearchService Index & Client Setup', () => {
    it('should configure searchable and filterable attributes on documents index', async () => {
      await meiliSearchService.initIndexSettings();

      expect(mockIndex.updateSettings).toHaveBeenCalledWith({
        searchableAttributes: ['title', 'contentMd', 'tagNames'],
        filterableAttributes: [
          'workspaceId',
          'isDeleted',
          'isRestricted',
          'allowedUserIds',
          'tagIds',
          'isLocked',
          'createdBy',
          'updatedAtTs',
        ],
        sortableAttributes: ['updatedAtTs'],
      });
    });

    it('should return client and index references gracefully', () => {
      expect(meiliSearchService.getClient()).toBeDefined();
      expect(meiliSearchService.getIndex()).toBeDefined();
    });

    it('should apply default highlight tags and attributes in search method', async () => {
      await meiliSearchService.search('架构');
      expect(mockIndex.search).toHaveBeenCalledWith('架构', {
        attributesToHighlight: ['title', 'contentMd'],
        highlightPreTag: '<em>',
        highlightPostTag: '</em>',
      });
    });
  });

  describe('2. Document Synchronization Logic (syncDocument, syncDocuments, deleteDocumentIndex)', () => {
    it('should sync an active public document with isRestricted=false and empty allowedUserIds', async () => {
      const record = meiliIndexDb.get('doc-public-1');
      expect(record).toBeDefined();
      expect(record.title).toBe('分布式高并发系统架构指南');
      expect(record.isRestricted).toBe(false);
      expect(record.isDeleted).toBe(false);
      expect(record.allowedUserIds).toEqual([]);
    });

    it('should sync a restricted document with explicit ACL whitelist', async () => {
      const record = meiliIndexDb.get('doc-restricted-1');
      expect(record).toBeDefined();
      expect(record.isRestricted).toBe(true);
      expect(record.allowedUserIds).toContain('user-editor');
    });

    it('should inherit restriction from nearest restricted ancestor for child documents', async () => {
      const record = meiliIndexDb.get('doc-child-restricted');
      expect(record).toBeDefined();
      expect(record.isRestricted).toBe(true);
      expect(record.allowedUserIds).toContain('user-editor');
    });

    it('should sync a soft-deleted document with isDeleted=true', async () => {
      const record = meiliIndexDb.get('doc-trash-1');
      expect(record).toBeDefined();
      expect(record.isDeleted).toBe(true);
    });

    it('should remove document from Meilisearch when document is deleted in DB', async () => {
      documentDb.delete('doc-public-1');
      await searchService.syncDocument('doc-public-1');

      expect(meiliIndexDb.has('doc-public-1')).toBe(false);
    });

    it('should support batch sync and batch deletion', async () => {
      await searchService.syncDocuments(['doc-restricted-1', 'doc-child-restricted']);
      expect(meiliIndexDb.has('doc-restricted-1')).toBe(true);

      await searchService.deleteDocumentsIndex(['doc-restricted-1', 'doc-child-restricted']);
      expect(meiliIndexDb.has('doc-restricted-1')).toBe(false);
      expect(meiliIndexDb.has('doc-child-restricted')).toBe(false);
    });

    it('should listen to channel:doc:index Redis messages and trigger syncDocument', async () => {
      // Modify doc-public-1 in DB
      documentDb.get('doc-public-1').title = '分布式架构新版实战';

      // Simulate Collab service publishing to channel:doc:index
      await mockRedis.triggerMessage(
        'channel:doc:index',
        JSON.stringify({ docId: 'doc-public-1' }),
      );

      const updatedRecord = meiliIndexDb.get('doc-public-1');
      expect(updatedRecord.title).toBe('分布式架构新版实战');
    });

    it('should correctly sync child documents inheriting restriction during batch sync', async () => {
      // Update doc-child-restricted's ancestor ACL and batch sync
      await searchService.syncDocuments(['doc-restricted-1', 'doc-child-restricted']);
      const childRecord = meiliIndexDb.get('doc-child-restricted');
      expect(childRecord.isRestricted).toBe(true);
      expect(childRecord.allowedUserIds).toContain('user-editor');
    });

    it('should update search index when channel:doc:reset is triggered by version restore', async () => {
      // doc-public-1 content restored to historical text
      documentDb.get('doc-public-1').contentMd = '# 恢复后的历史正文';
      await mockRedis.triggerMessage(
        'channel:doc:reset',
        JSON.stringify({ docId: 'doc-public-1', newVersion: 4 }),
      );
      const updatedRecord = meiliIndexDb.get('doc-public-1');
      expect(updatedRecord.contentMd).toBe('# 恢复后的历史正文');
    });
  });

  describe('3. Search Input & Workspace Authorization Validation (API-60)', () => {
    it('should return empty array if query string is empty or whitespace only with no filters', async () => {
      await expect(
        searchController.search('ws-1', 'user-editor', { q: '' }),
      ).resolves.toEqual([]);

      await expect(
        searchController.search('ws-1', 'user-editor', { q: '   ' }),
      ).resolves.toEqual([]);
    });

    it('should throw NotFoundException if workspace does not exist', async () => {
      await expect(
        searchController.search('ws-non-existent', 'user-editor', { q: '分布式' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException if user is not a workspace member', async () => {
      await expect(
        searchController.search('ws-1', 'user-intruder', { q: '分布式' }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('4. Chinese Full-Text Search with Highlighting (FR-16)', () => {
    it('should return matching documents with highlighted title and content using <em> tags', async () => {
      const results = await searchController.search('ws-1', 'user-owner', {
        q: '分布式',
      });

      expect(results.length).toBeGreaterThanOrEqual(1);
      const publicHit = results.find((r) => r.docId === 'doc-public-1');
      expect(publicHit).toBeDefined();
      expect(publicHit!.highlightedTitle).toContain('<em>分布式</em>');
      expect(publicHit!.highlightedContent).toContain('<em>分布式</em>');
      expect(publicHit!.title).toBe('分布式高并发系统架构指南');
    });

    it('should respect custom limit parameter', async () => {
      const results = await searchController.search('ws-1', 'user-owner', {
        q: '分布式',
        limit: 1,
      });

      expect(results.length).toBe(1);
    });
  });

  describe('5. ACL Dynamic Security Filtering (ACL 动态安全过滤)', () => {
    it('Space OWNER should search and retrieve all documents (including restricted)', async () => {
      const results = await searchController.search('ws-1', 'user-owner', {
        q: '分布式',
      });

      const docIds = results.map((r) => r.docId);
      // Public doc
      expect(docIds).toContain('doc-public-1');
      // Restricted doc
      expect(docIds).toContain('doc-restricted-1');
      // Child of restricted doc
      expect(docIds).toContain('doc-child-restricted');
      // Trash doc must NEVER be returned
      expect(docIds).not.toContain('doc-trash-1');
    });

    it('Space ADMIN cannot bypass an independent document whitelist', async () => {
      const results = await searchController.search('ws-1', 'user-admin', {
        q: '分布式',
      });

      const docIds = results.map((r) => r.docId);
      expect(docIds).not.toContain('doc-restricted-1');
      expect(docIds).not.toContain('doc-child-restricted');
      expect(docIds).not.toContain('doc-trash-1');
    });

    it('Whitelisted user-editor CAN retrieve restricted documents they are permitted to view', async () => {
      const results = await searchController.search('ws-1', 'user-editor', {
        q: '分布式',
      });

      const docIds = results.map((r) => r.docId);
      expect(docIds).toContain('doc-public-1');
      expect(docIds).toContain('doc-restricted-1');
      expect(docIds).toContain('doc-child-restricted');
    });

    it('Regular member (user-stranger) CANNOT search restricted documents (Zero Info Leakage)', async () => {
      // user-stranger is a member of ws-1, but NOT in ACL of doc-restricted-1
      const results = await searchController.search('ws-1', 'user-stranger', {
        q: '分布式',
      });

      const docIds = results.map((r) => r.docId);
      // Public doc is visible
      expect(docIds).toContain('doc-public-1');
      // Restricted docs MUST BE STRICTLY FILTERED OUT
      expect(docIds).not.toContain('doc-restricted-1');
      expect(docIds).not.toContain('doc-child-restricted');
      expect(docIds).not.toContain('doc-trash-1');
    });

    it('Searching specifically for confidential keywords returns 0 hits for unauthorized member', async () => {
      const results = await searchController.search('ws-1', 'user-stranger', {
        q: '商业核心机密',
      });

      expect(results).toHaveLength(0);
    });

    it('Soft-deleted documents in trash must NEVER be returned even if query matches', async () => {
      const results = await searchController.search('ws-1', 'user-owner', {
        q: '回收站',
      });

      expect(results.some((r) => r.docId === 'doc-trash-1')).toBe(false);
    });

    it('should safely compile filter even if workspaceId contains quotes', async () => {
      workspaceDb.set('ws-1"inject', { id: 'ws-1"inject', name: '测试空间', ownerId: 'user-owner' });
      workspaceMemberDb.set('ws-1"inject_user-owner', { workspaceId: 'ws-1"inject', userId: 'user-owner', role: UserRole.OWNER });

      const results = await searchService.search('ws-1"inject', 'user-owner', { q: '分布式' });
      expect(Array.isArray(results)).toBe(true);
    });
  });

  describe('6. Secondary Database Validation (主库防脏读二次校验)', () => {
    it('should filter out stale hits when document is soft-deleted in DB but still in Meilisearch', async () => {
      // Intentionally simulate Meilisearch index being out-of-sync:
      // Meilisearch says doc-public-1 is not deleted, but DB says isDeleted = true!
      documentDb.get('doc-public-1').isDeleted = true;

      const results = await searchController.search('ws-1', 'user-owner', {
        q: '分布式',
      });

      // The secondary DB check must filter doc-public-1 out!
      const docIds = results.map((r) => r.docId);
      expect(docIds).not.toContain('doc-public-1');
    });

    it('should filter out stale hits when ACL permission was revoked in DB', async () => {
      // Revoke user-editor's ACL on doc-restricted-1 in DB without updating Meilisearch
      documentAclDb.delete('doc-restricted-1_user-editor');

      const results = await searchController.search('ws-1', 'user-editor', {
        q: '商业核心机密',
      });

      // Secondary DB permission guard check must intercept and filter out the hit
      expect(results).toHaveLength(0);
    });

    it('should filter out hits if document was physically purged from DB', async () => {
      // Document exists in Meilisearch index, but completely purged from DB
      documentDb.delete('doc-restricted-1');

      const results = await searchController.search('ws-1', 'user-owner', {
        q: '商业核心机密',
      });

      expect(results).toHaveLength(0);
    });

    it('should preserve latest DB title and updatedAt while retaining highlighted snippets', async () => {
      // Reset doc-public-1 to active
      documentDb.get('doc-public-1').isDeleted = false;
      const latestDate = new Date('2026-11-05T12:00:00Z');
      documentDb.get('doc-public-1').updatedAt = latestDate;
      documentDb.get('doc-public-1').title = '分布式高并发系统架构指南（DB最新版）';

      const results = await searchController.search('ws-1', 'user-owner', {
        q: '分布式',
      });

      const publicHit = results.find((r) => r.docId === 'doc-public-1');
      expect(publicHit).toBeDefined();
      expect(publicHit!.title).toBe('分布式高并发系统架构指南（DB最新版）');
      expect(publicHit!.highlightedTitle).toContain('<em>分布式</em>');
      expect(publicHit!.updatedAt).toBe(latestDate.toISOString());
    });
  });
});
