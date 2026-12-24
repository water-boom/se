import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UserRole } from '@syncnote/shared';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';
import { MeiliSearchService } from '../../src/modules/search/meilisearch.service';
import { SearchService } from '../../src/modules/search/search.service';
import { SearchController } from '../../src/modules/search/search.controller';
import { SearchQueryRequestDto } from '../../src/modules/search/dto/search-query.dto';
import { TagService } from '../../src/modules/tag/tag.service';

describe('Wave 2B S-KB-2: Multi-Dimensional & Cross-Workspace Search', () => {
  let searchService: SearchService;
  let meiliSearchService: MeiliSearchService;
  let searchController: SearchController;
  let tagService: TagService;

  const workspaceDb = new Map<string, any>();
  const workspaceMemberDb = new Map<string, any>();
  const documentDb = new Map<string, any>();
  const documentAclDb = new Map<string, any>();
  const tagDb = new Map<string, any>();
  const relTagDb = new Map<string, any>();
  const meiliIndexDb = new Map<string, any>();

  let mockPrisma: any;
  let mockIndex: any;
  let failMeiliNext = false;

  beforeEach(async () => {
    workspaceDb.clear();
    workspaceMemberDb.clear();
    documentDb.clear();
    documentAclDb.clear();
    tagDb.clear();
    relTagDb.clear();
    meiliIndexDb.clear();
    failMeiliNext = false;

    workspaceDb.set('ws-1', { id: 'ws-1', name: 'Alpha Space', ownerId: 'user-a' });
    workspaceDb.set('ws-2', { id: 'ws-2', name: 'Beta Space', ownerId: 'user-b' });
    workspaceDb.set('ws-3', { id: 'ws-3', name: 'Gamma Private', ownerId: 'user-c' });

    // user-a is OWNER of ws-1, EDITOR of ws-2, NOT in ws-3
    workspaceMemberDb.set('ws-1_user-a', {
      workspaceId: 'ws-1',
      userId: 'user-a',
      role: UserRole.OWNER,
    });
    workspaceMemberDb.set('ws-2_user-a', {
      workspaceId: 'ws-2',
      userId: 'user-a',
      role: UserRole.EDITOR,
    });
    workspaceMemberDb.set('ws-1_user-b', {
      workspaceId: 'ws-1',
      userId: 'user-b',
      role: UserRole.EDITOR,
    });

    tagDb.set('tag-arch', {
      id: 'tag-arch',
      workspaceId: 'ws-1',
      name: '架构',
      color: '#108ee9',
    });

    documentDb.set('doc-1', {
      id: 'doc-1',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-1/',
      title: '架构总览',
      contentMd: '微服务与协同编辑架构设计',
      isDeleted: false,
      isRestricted: false,
      isLocked: true,
      createdBy: 'user-a',
      reviewAt: new Date('2026-12-31T00:00:00Z'),
      updatedAt: new Date('2026-12-10T10:00:00Z'),
    });

    documentDb.set('doc-2', {
      id: 'doc-2',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-2/',
      title: '普通笔记',
      contentMd: '日常会议记录',
      isDeleted: false,
      isRestricted: false,
      isLocked: false,
      createdBy: 'user-b',
      reviewAt: null,
      updatedAt: new Date('2026-12-01T10:00:00Z'),
    });

    documentDb.set('doc-ws1-restricted', {
      id: 'doc-ws1-restricted',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-ws1-restricted/',
      title: 'Alpha 机密路线图',
      contentMd: '仅 OWNER 与白名单可见',
      isDeleted: false,
      isRestricted: true,
      isLocked: false,
      createdBy: 'user-b',
      reviewAt: null,
      updatedAt: new Date('2026-12-11T10:00:00Z'),
    });

    documentDb.set('doc-ws2-public', {
      id: 'doc-ws2-public',
      workspaceId: 'ws-2',
      parentId: null,
      treePath: '/doc-ws2-public/',
      title: 'Beta 公共架构指南',
      contentMd: '跨空间公共知识文档',
      isDeleted: false,
      isRestricted: false,
      isLocked: true,
      createdBy: 'user-b',
      reviewAt: null,
      updatedAt: new Date('2026-12-12T10:00:00Z'),
    });

    documentDb.set('doc-ws2-restricted', {
      id: 'doc-ws2-restricted',
      workspaceId: 'ws-2',
      parentId: null,
      treePath: '/doc-ws2-restricted/',
      title: 'Beta 绝密预算',
      contentMd: 'user-a 在 ws-2 仅是普通 EDITOR 且无 ACL，不可见',
      isDeleted: false,
      isRestricted: true,
      isLocked: false,
      createdBy: 'user-b',
      reviewAt: null,
      updatedAt: new Date('2026-12-12T12:00:00Z'),
    });

    documentDb.set('doc-ws3-other', {
      id: 'doc-ws3-other',
      workspaceId: 'ws-3',
      parentId: null,
      treePath: '/doc-ws3-other/',
      title: 'Gamma 架构文档',
      contentMd: 'user-a 不属于 ws-3',
      isDeleted: false,
      isRestricted: false,
      isLocked: false,
      createdBy: 'user-c',
      reviewAt: null,
      updatedAt: new Date('2026-12-12T12:00:00Z'),
    });

    relTagDb.set('doc-1_tag-arch', { docId: 'doc-1', tagId: 'tag-arch' });

    mockPrisma = {
      $transaction: jest.fn(async (cb: any) => cb(mockPrisma)),
      $executeRaw: jest.fn(async () => 0),
      workspace: {
        findUnique: jest.fn(async ({ where }: any) => workspaceDb.get(where.id) || null),
        findMany: jest.fn(async ({ where }: any) => {
          const inSet = where?.id?.in ? new Set(where.id.in) : null;
          return Array.from(workspaceDb.values()).filter(
            (w) => !inSet || inSet.has(w.id),
          );
        }),
      },
      workspaceMember: {
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`;
          return workspaceMemberDb.get(key) || null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          return Array.from(workspaceMemberDb.values())
            .filter((m) => m.userId === where.userId)
            .map((m) => ({
              ...m,
              workspace: workspaceDb.get(m.workspaceId) || null,
            }));
        }),
      },
      document: {
        findUnique: jest.fn(async ({ where }: any) => documentDb.get(where.id) || null),
        findMany: jest.fn(async ({ where, take }: any) => {
          let list = Array.from(documentDb.values());
          if (where?.id?.in) {
            const inSet = new Set(where.id.in);
            list = list.filter((d) => inSet.has(d.id));
          }
          if (where?.workspaceId) {
            if (typeof where.workspaceId === 'string') {
              list = list.filter((d) => d.workspaceId === where.workspaceId);
            } else if (where.workspaceId.in) {
              const wsSet = new Set(where.workspaceId.in);
              list = list.filter((d) => wsSet.has(d.workspaceId));
            }
          }
          if (where?.isDeleted !== undefined) {
            list = list.filter((d) => d.isDeleted === where.isDeleted);
          }
          if (where?.isRestricted !== undefined) {
            list = list.filter((d) => d.isRestricted === where.isRestricted);
          }
          if (where?.isLocked !== undefined) {
            list = list.filter((d) => Boolean(d.isLocked) === where.isLocked);
          }
          if (where?.createdBy !== undefined) {
            list = list.filter((d) => d.createdBy === where.createdBy);
          }
          if (where?.updatedAt) {
            if (where.updatedAt.gte) {
              list = list.filter(
                (d) => new Date(d.updatedAt).getTime() >= where.updatedAt.gte.getTime(),
              );
            }
            if (where.updatedAt.lte) {
              list = list.filter(
                (d) => new Date(d.updatedAt).getTime() <= where.updatedAt.lte.getTime(),
              );
            }
          }
          if (where?.tags?.some?.tagId) {
            const targetTagId = where.tags.some.tagId;
            list = list.filter((d) =>
              Array.from(relTagDb.values()).some(
                (r) => r.docId === d.id && r.tagId === targetTagId,
              ),
            );
          }
          if (where?.OR && Array.isArray(where.OR)) {
            list = list.filter((d) =>
              where.OR.some((cond: any) => {
                if (cond.title?.contains) {
                  return (d.title || '')
                    .toLowerCase()
                    .includes(cond.title.contains.toLowerCase());
                }
                if (cond.contentMd?.contains) {
                  return (d.contentMd || '')
                    .toLowerCase()
                    .includes(cond.contentMd.contains.toLowerCase());
                }
                return false;
              }),
            );
          }
          if (take) {
            list = list.slice(0, take);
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
          if (where?.docId?.in) {
            const set = new Set(where.docId.in);
            list = list.filter((a) => set.has(a.docId));
          }
          if (where?.userId) {
            list = list.filter((a) => a.userId === where.userId);
          }
          return list;
        }),
      },
      tag: {
        findUnique: jest.fn(async ({ where }: any) => tagDb.get(where.id) || null),
        delete: jest.fn(async ({ where }: any) => {
          const t = tagDb.get(where.id);
          tagDb.delete(where.id);
          for (const [k, v] of relTagDb.entries()) {
            if (v.tagId === where.id) relTagDb.delete(k);
          }
          return t;
        }),
      },
      relDocumentTag: {
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.docId_tagId.docId}_${where.docId_tagId.tagId}`;
          return relTagDb.get(key) || null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          let list = Array.from(relTagDb.values());
          if (where?.docId?.in) {
            const set = new Set(where.docId.in);
            list = list.filter((r) => set.has(r.docId));
          }
          if (where?.tagId) {
            list = list.filter((r) => r.tagId === where.tagId);
          }
          return list;
        }),
        create: jest.fn(async ({ data }: any) => {
          const entry = { docId: data.docId, tagId: data.tagId };
          relTagDb.set(`${data.docId}_${data.tagId}`, entry);
          return entry;
        }),
        deleteMany: jest.fn(async ({ where }: any) => {
          let count = 0;
          for (const [k, v] of relTagDb.entries()) {
            if (v.docId === where.docId && v.tagId === where.tagId) {
              relTagDb.delete(k);
              count++;
            }
          }
          return { count };
        }),
      },
    };

    mockIndex = {
      updateSettings: jest.fn(async () => ({ taskUid: 1 })),
      addDocuments: jest.fn(async (docs: any[]) => {
        for (const d of docs) meiliIndexDb.set(d.id, { ...d });
        return { taskUid: 2 };
      }),
      deleteDocument: jest.fn(async (id: string) => {
        meiliIndexDb.delete(id);
        return { taskUid: 3 };
      }),
      deleteDocuments: jest.fn(async (ids: string[]) => {
        for (const id of ids) meiliIndexDb.delete(id);
        return { taskUid: 4 };
      }),
      search: jest.fn(async (query: string, params?: any) => {
        if (failMeiliNext) {
          throw new Error('Meilisearch connection refused');
        }
        const filterStr: string = params?.filter || '';
        const limit: number = params?.limit || 20;
        const hits: any[] = [];

        for (const doc of meiliIndexDb.values()) {
          const wsInMatch = filterStr.match(/workspaceId IN \[([^\]]+)\]/);
          if (wsInMatch) {
            const allowedWs = wsInMatch[1]
              .split(',')
              .map((s) => s.trim().replace(/^"|"$/g, ''));
            if (!allowedWs.includes(doc.workspaceId)) continue;
          } else {
            const wsEqMatch = filterStr.match(/workspaceId\s*=\s*"([^"]+)"/);
            if (wsEqMatch && doc.workspaceId !== wsEqMatch[1]) continue;
          }

          if (filterStr.includes('isDeleted = false') && doc.isDeleted) continue;

          const tagMatch = filterStr.match(/tagIds\s*=\s*"([^"]+)"/);
          if (tagMatch && !(doc.tagIds || []).includes(tagMatch[1])) continue;

          const lockMatch = filterStr.match(/isLocked\s*=\s*(true|false)/);
          if (lockMatch && String(Boolean(doc.isLocked)) !== lockMatch[1]) continue;

          const creatorMatch = filterStr.match(/createdBy\s*=\s*"([^"]+)"/);
          if (creatorMatch && doc.createdBy !== creatorMatch[1]) continue;

          const afterMatch = filterStr.match(/updatedAtTs\s*>=\s*(\d+)/);
          if (afterMatch && doc.updatedAtTs < Number(afterMatch[1])) continue;

          const beforeMatch = filterStr.match(/updatedAtTs\s*<=\s*(\d+)/);
          if (beforeMatch && doc.updatedAtTs > Number(beforeMatch[1])) continue;

          const q = (query || '').trim().toLowerCase();
          if (q) {
            const tMatch = (doc.title || '').toLowerCase().includes(q);
            const cMatch = (doc.contentMd || '').toLowerCase().includes(q);
            if (!tMatch && !cMatch) continue;
          }

          hits.push({
            ...doc,
            _formatted: {
              ...doc,
              title: q
                ? doc.title.replace(new RegExp(query, 'gi'), '<em>$&</em>')
                : doc.title,
              contentMd: q
                ? doc.contentMd.replace(new RegExp(query, 'gi'), '<em>$&</em>')
                : doc.contentMd,
            },
          });
          if (hits.length >= limit) break;
        }

        return { hits };
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SearchController],
      providers: [
        SearchService,
        MeiliSearchService,
        DocumentPermissionGuard,
        TagService,
        { provide: PrismaService, useValue: mockPrisma },
        {
          provide: ConfigService,
          useValue: { get: () => null },
        },
        {
          provide: RedisService,
          useValue: { getClient: () => null },
        },
      ],
    }).compile();

    searchService = module.get(SearchService);
    meiliSearchService = module.get(MeiliSearchService);
    searchController = module.get(SearchController);
    tagService = module.get(TagService);

    meiliSearchService.setClient({ index: () => mockIndex });

    await searchService.syncDocuments(Array.from(documentDb.keys()));
  });

  it('validates SearchQueryRequestDto query transforms cleanly', async () => {
    const dto = plainToInstance(SearchQueryRequestDto, {
      q: '',
      isLocked: 'true',
      limit: '15',
      tagId: 'tag-arch',
      updatedAfter: '2026-12-01T00:00:00Z',
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.isLocked).toBe(true);
    expect(dto.limit).toBe(15);

    const dtoFalse = plainToInstance(SearchQueryRequestDto, {
      isLocked: 'false',
    });
    expect(await validate(dtoFalse)).toHaveLength(0);
    expect(dtoFalse.isLocked).toBe(false);
  });

  it('indexes tagIds, isLocked, createdBy, updatedAt, and updatedAtTs and re-indexes on tag attach/detach/delete', async () => {
    const rec1 = meiliIndexDb.get('doc-1');
    expect(rec1.tagIds).toEqual(['tag-arch']);
    expect(rec1.isLocked).toBe(true);
    expect(rec1.createdBy).toBe('user-a');
    expect(typeof rec1.updatedAt).toBe('string');
    expect(typeof rec1.updatedAtTs).toBe('number');

    await tagService.attachTag('doc-2', 'user-a', { tagId: 'tag-arch' });
    await new Promise((r) => setTimeout(r, 10));
    expect(meiliIndexDb.get('doc-2').tagIds).toEqual(['tag-arch']);

    await tagService.detachTag('doc-2', 'tag-arch', 'user-a');
    await new Promise((r) => setTimeout(r, 10));
    expect(meiliIndexDb.get('doc-2').tagIds).toEqual([]);

    documentDb.get('doc-1').isLocked = false;
    await tagService.deleteTag('tag-arch', 'user-a');
    await new Promise((r) => setTimeout(r, 10));
    expect(meiliIndexDb.get('doc-1').tagIds).toEqual([]);
  });

  it('supports empty q with isLocked/tagId/createdBy/date filters and enriches result metadata', async () => {
    const lockedRes = await searchController.search('ws-1', 'user-a', {
      q: '',
      isLocked: true,
    });
    expect(lockedRes.map((r) => r.docId)).toEqual(['doc-1']);
    expect(lockedRes[0]).toMatchObject({
      docId: 'doc-1',
      workspaceId: 'ws-1',
      workspaceName: 'Alpha Space',
      isLocked: true,
      tagIds: ['tag-arch'],
      createdBy: 'user-a',
      treePath: '/doc-1/',
      reviewAt: '2026-12-31T00:00:00.000Z',
    });

    const taggedRes = await searchController.search('ws-1', 'user-a', {
      tagId: 'tag-arch',
    });
    expect(taggedRes.map((r) => r.docId)).toEqual(['doc-1']);

    const byCreatorRes = await searchController.search('ws-1', 'user-a', {
      createdBy: 'user-b',
      updatedAfter: '2026-12-05T00:00:00Z',
    });
    expect(byCreatorRes.map((r) => r.docId)).toEqual(['doc-ws1-restricted']);
  });

  it('rejects invalid date range in search criteria', async () => {
    await expect(
      searchController.search('ws-1', 'user-a', {
        updatedAfter: '2026-12-15T00:00:00Z',
        updatedBefore: '2026-12-01T00:00:00Z',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('supports cross-workspace search with strict per-workspace BR-02 restricted doc exclusion', async () => {
    const res = await searchController.searchAllWorkspaces(
      { id: 'user-a', tokenType: 'access' },
      { q: '' , updatedAfter: '2026-12-09T00:00:00Z' },
    );

    const docIds = res.map((r) => r.docId);
    // user-a is OWNER of ws-1 -> sees doc-1 & doc-ws1-restricted
    expect(docIds).toContain('doc-1');
    expect(docIds).toContain('doc-ws1-restricted');
    // user-a is EDITOR of ws-2 -> sees doc-ws2-public, CANNOT see doc-ws2-restricted
    expect(docIds).toContain('doc-ws2-public');
    expect(docIds).not.toContain('doc-ws2-restricted');
    // user-a is NOT member of ws-3 -> never sees doc-ws3-other
    expect(docIds).not.toContain('doc-ws3-other');

    const ws2Item = res.find((r) => r.docId === 'doc-ws2-public');
    expect(ws2Item?.workspaceId).toBe('ws-2');
    expect(ws2Item?.workspaceName).toBe('Beta Space');
  });

  it('rejects share tokens on GET /search with 403 ForbiddenException', async () => {
    await expect(
      searchController.searchAllWorkspaces(
        { id: 'guest_tk_1', tokenType: 'share', isShareGuest: true },
        { q: '架构' },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('falls back to PostgreSQL when Meilisearch fails while enforcing filters and 3-layer security', async () => {
    failMeiliNext = true;

    const singleWsFallback = await searchController.search('ws-1', 'user-b', {
      q: '架构',
      isLocked: true,
    });
    expect(singleWsFallback.map((r) => r.docId)).toEqual(['doc-1']);
    expect(singleWsFallback[0].highlightedTitle).toContain('<em>架构</em>');

    const crossWsFallback = await searchController.searchAllWorkspaces(
      { id: 'user-a' },
      { q: '绝密' },
    );
    // doc-ws2-restricted matches keyword "绝密", but user-a has no access in ws-2
    expect(crossWsFallback).toEqual([]);

    const crossWsPublicFallback = await searchController.searchAllWorkspaces(
      { id: 'user-a' },
      { q: '架构' },
    );
    const ids = crossWsPublicFallback.map((r) => r.docId);
    expect(ids).toContain('doc-1');
    expect(ids).toContain('doc-ws2-public');
    expect(ids).not.toContain('doc-ws3-other');
  });
});
