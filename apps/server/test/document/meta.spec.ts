import { Test, TestingModule } from '@nestjs/testing';
import { DocumentController } from '../../src/modules/document/document.controller';
import { DocumentService } from '../../src/modules/document/document.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { LexoRankService } from '../../src/modules/tree/lexorank.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { DocPermission } from '@syncnote/shared';
import { ForbiddenException, NotFoundException } from '@nestjs/common';

describe('Task-28: Document Facade Metadata (Emoji / Cover) Persistence', () => {
  let controller: DocumentController;
  let service: DocumentService;

  const mockDbDocs: any[] = [
    {
      id: 'doc-1',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-1/',
      rank: '0|100000:',
      title: '产品设计白皮书',
      contentAst: {
        type: 'doc',
        meta: {
          icon: '🚀',
          cover: 'linear-gradient(135deg, #a1c4fd 0%, #c2e9fb 100%)',
        },
        content: [],
      },
      contentMd: '',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-alice',
      createdAt: new Date('2026-11-10T10:00:00Z'),
      updatedAt: new Date('2026-11-10T10:00:00Z'),
    },
    {
      id: 'doc-2',
      workspaceId: 'ws-1',
      parentId: 'doc-1',
      treePath: '/doc-1/doc-2/',
      rank: '0|100001:',
      title: '子页面无图标',
      contentAst: {
        type: 'doc',
        content: [],
      },
      contentMd: '',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-alice',
      createdAt: new Date('2026-11-10T10:05:00Z'),
      updatedAt: new Date('2026-11-10T10:05:00Z'),
    },
  ];

  const mockPrisma = {
    workspace: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id === 'ws-1') return { id: 'ws-1', name: 'Work' };
        return null;
      }),
    },
    workspaceMember: {
      findUnique: jest.fn(async ({ where }: any) => {
        return { workspaceId: 'ws-1', userId: 'user-alice', role: 'OWNER' };
      }),
    },
    document: {
      findUnique: jest.fn(async ({ where }: any) => {
        return mockDbDocs.find((d) => d.id === where.id) || null;
      }),
      findMany: jest.fn(async ({ where }: any) => {
        return mockDbDocs.filter((d) => d.workspaceId === where.workspaceId && !d.isDeleted);
      }),
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => {
        const doc = {
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockDbDocs.push(doc);
        return doc;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const doc = mockDbDocs.find((d) => d.id === where.id);
        if (doc) {
          Object.assign(doc, data, { updatedAt: new Date() });
          return doc;
        }
        throw new NotFoundException();
      }),
    },
    documentVersion: {
      create: jest.fn(async () => ({})),
    },
    documentAcl: {
      findMany: jest.fn(async () => []),
    },
    $transaction: jest.fn(async (cb: any) => cb(mockPrisma)),
  };

  const mockGuard = {
    resolveEffectivePermission: jest.fn(async (doc: any, user: any) => {
      if (user.userId === 'user-stranger') return DocPermission.NONE;
      if (user.userId === 'user-viewer') return DocPermission.READ;
      return DocPermission.EDIT;
    }),
    assertUnlocked: jest.fn((doc: any) => {
      if (doc?.isLocked) throw new ForbiddenException('文档已定稿锁定，解锁前禁止修改');
    }),
  };

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [DocumentController],
      providers: [
        DocumentService,
        LexoRankService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: DocumentPermissionGuard, useValue: mockGuard },
      ],
    }).compile();

    controller = module.get<DocumentController>(DocumentController);
    service = module.get<DocumentService>(DocumentService);
  });

  it('1. GET tree returns document nodes with custom icon and cover extracted from contentAst.meta', async () => {
    const tree = await controller.getTree('ws-1', 'user-alice');
    expect(tree.length).toBe(1);

    const rootNode = tree[0];
    expect(rootNode.id).toBe('doc-1');
    expect(rootNode.icon).toBe('🚀');
    expect(rootNode.cover).toBe('linear-gradient(135deg, #a1c4fd 0%, #c2e9fb 100%)');

    // Child node without icon defaults to null
    expect(rootNode.children?.length).toBe(1);
    expect(rootNode.children![0].id).toBe('doc-2');
    expect(rootNode.children![0].icon).toBeNull();
    expect(rootNode.children![0].cover).toBeNull();
  });

  it('2. PATCH /api/v1/documents/:docId/meta updates emoji and cover on dedicated columns', async () => {
    const res = await controller.updateMeta(
      'doc-1',
      'user-alice',
      {},
      { icon: '💡', cover: 'linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%)' },
    );

    expect(res.icon).toBe('💡');
    expect(res.cover).toBe('linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%)');
  });

  it('3. PATCH /api/v1/documents/:docId/meta supports clearing cover by passing null', async () => {
    const res = await controller.updateMeta(
      'doc-1',
      'user-alice',
      {},
      { cover: null },
    );

    expect(res.icon).toBe('💡');
    expect(res.cover).toBeNull();
  });

  it('4. Rejects metadata modification when user does not have EDIT permission', async () => {
    await expect(
      controller.updateMeta('doc-1', 'user-viewer', {}, { icon: '🎯' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('5. Rejects metadata modification while the document is freeze-locked', async () => {
    mockDbDocs[0].isLocked = true;
    await expect(
      controller.updateMeta('doc-1', 'user-alice', {}, { icon: '🔒' }),
    ).rejects.toThrow(ForbiddenException);
    mockDbDocs[0].isLocked = false;
  });

  it('6. POST /api/v1/documents supports setting initial icon & cover during creation', async () => {
    const res = await controller.create(
      'user-alice',
      {
        workspaceId: 'ws-1',
        title: '全新路线图',
        icon: '🗺️',
        cover: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
      },
    );

    expect(res.title).toBe('全新路线图');
    expect(res.icon).toBe('🗺️');
    expect(res.cover).toBe('linear-gradient(135deg, #667eea 0%, #764ba2 100%)');
    expect(res.contentAst.meta).toBeUndefined();
  });
});
