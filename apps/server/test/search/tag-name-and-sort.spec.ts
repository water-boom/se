import { DocPermission, UserRole } from '@syncnote/shared';
import { MeiliSearchService } from '../../src/modules/search/meilisearch.service';
import { SearchService } from '../../src/modules/search/search.service';

describe('Search tagNames indexing & explicit updatedAt sort', () => {
  it('configures tagNames as searchable and updatedAtTs as sortable in Meilisearch', async () => {
    const updateSettings = jest.fn().mockResolvedValue({});
    const config: any = { get: jest.fn(() => undefined) };
    const service = new MeiliSearchService(config);
    service.setClient({ index: () => ({ updateSettings }) });

    await service.initIndexSettings();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        searchableAttributes: ['title', 'contentMd', 'tagNames'],
        sortableAttributes: ['updatedAtTs'],
      }),
    );
  });

  it('indexes tagNames, forwards sort to Meilisearch, and matches/sorts tagNames in PG fallback', async () => {
    const docs = [
      {
        id: 'd1',
        workspaceId: 'ws-1',
        parentId: null,
        treePath: '/d1/',
        title: '指南一',
        contentMd: '正文内容',
        isDeleted: false,
        isRestricted: false,
        isLocked: false,
        createdBy: 'u1',
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      {
        id: 'd2',
        workspaceId: 'ws-1',
        parentId: null,
        treePath: '/d2/',
        title: '指南二',
        contentMd: '另一篇正文',
        isDeleted: false,
        isRestricted: false,
        isLocked: false,
        createdBy: 'u1',
        updatedAt: new Date('2026-02-01T00:00:00.000Z'),
      },
    ];
    const rels = [
      { docId: 'd1', tagId: 't-sop' },
      { docId: 'd2', tagId: 't-sop' },
    ];
    const tags = [{ id: 't-sop', name: '发布规范' }];

    const prisma: any = {
      workspace: {
        findUnique: jest.fn(async () => ({ id: 'ws-1', name: 'Workspace 1' })),
      },
      workspaceMember: {
        findUnique: jest.fn(async () => ({ workspaceId: 'ws-1', userId: 'u1', role: UserRole.EDITOR })),
      },
      document: {
        findMany: jest.fn(async () => docs),
      },
      documentAcl: { findMany: jest.fn(async () => []) },
      relDocumentTag: { findMany: jest.fn(async () => rels) },
      tag: { findMany: jest.fn(async () => tags) },
    };

    const addOrUpdateDocuments = jest.fn().mockResolvedValue({});
    const meiliSearch = jest.fn().mockResolvedValue({ hits: [] });
    const meili: any = {
      addOrUpdateDocuments,
      deleteDocuments: jest.fn(),
      deleteDocument: jest.fn(),
      search: meiliSearch,
    };

    const guard: any = {
      resolveEffectivePermission: jest.fn(async () => DocPermission.EDIT),
    };

    const service = new SearchService(prisma, meili, guard);

    // 1. Sync includes tagNames
    await service.syncDocuments(['d1', 'd2']);
    expect(addOrUpdateDocuments).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: 'd1', tagNames: ['发布规范'] }),
        expect.objectContaining({ id: 'd2', tagNames: ['发布规范'] }),
      ]),
    );

    // 2. Explicit sort forwarded to Meilisearch
    await service.search('ws-1', 'u1', { q: '发布规范', sort: 'updated_asc' });
    expect(meiliSearch).toHaveBeenCalledWith(
      '发布规范',
      expect.objectContaining({ sort: ['updatedAtTs:asc'] }),
    );

    // 3. Fallback matches keyword in tagNames and honors updated_asc / updated_desc
    meiliSearch.mockRejectedValueOnce(new Error('offline'));
    const ascResults = await service.search('ws-1', 'u1', { q: '发布规范', sort: 'updated_asc' });
    expect(ascResults.map((r) => r.docId)).toEqual(['d1', 'd2']);

    meiliSearch.mockRejectedValueOnce(new Error('offline'));
    const descResults = await service.search('ws-1', 'u1', { q: '发布规范', sort: 'updated_desc' });
    expect(descResults.map((r) => r.docId)).toEqual(['d2', 'd1']);
  });
});
