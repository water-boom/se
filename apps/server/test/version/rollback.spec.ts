import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { VersionService } from '../../src/modules/version/version.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { DocPermission } from '@syncnote/shared';

describe('Task-18: Version Snapshot, Myers Diff & Forward Rollback (rollback.spec.ts)', () => {
  let versionService: VersionService;
  let mockPrisma: any;
  let mockRedis: any;
  let mockGuard: any;

  const docDb = new Map<string, any>();
  const versionDb = new Map<string, any>();
  const publishedEvents: Array<{ channel: string; message: any }> = [];

  beforeEach(async () => {
    docDb.clear();
    versionDb.clear();
    publishedEvents.length = 0;

    mockGuard = {
      resolveEffectivePermission: jest.fn(async (doc: any, user: any) => {
        const userId = user?.userId;
        if (userId === 'user-stranger') return DocPermission.NONE;
        if (userId === 'user-viewer') return DocPermission.READ;
        return DocPermission.EDIT;
      }),
    };

    docDb.set('doc-1', {
      id: 'doc-1',
      workspaceId: 'ws-1',
      title: '版本受控核心方案',
      contentAst: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '初始正文 V1' }] }] },
      contentMd: 'Header\nInitial text line 1\nCommon footer',
      currentVersion: 1,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
    });

    versionDb.set('doc-1_1', {
      id: 'ver-1',
      docId: 'doc-1',
      versionNum: 1,
      title: '版本受控核心方案',
      contentAst: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '初始正文 V1' }] }] },
      contentMd: 'Header\nInitial text line 1\nCommon footer',
      changeNote: '初始版本发布',
      authorId: 'user-1',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      author: { username: 'Author1' },
    });

    mockRedis = {
      publish: jest.fn(async (channel: string, message: string) => {
        publishedEvents.push({ channel, message: JSON.parse(message) });
        return 1;
      }),
    };

    mockPrisma = {
      $transaction: jest.fn(async (promises: any[]) => {
        return Promise.all(promises);
      }),
      document: {
        findUnique: jest.fn(async ({ where }: any) => {
          return docDb.get(where.id) || null;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const current = docDb.get(where.id);
          if (!current) throw new NotFoundException();
          const updated = { ...current, ...data };
          docDb.set(where.id, updated);
          return updated;
        }),
      },
      documentVersion: {
        create: jest.fn(async ({ data }: any) => {
          const id = `ver-${data.versionNum}`;
          const record = {
            id,
            ...data,
            createdAt: new Date(),
            author: { username: 'Author' },
          };
          versionDb.set(`${data.docId}_${data.versionNum}`, record);
          return record;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          const list: any[] = [];
          for (const v of versionDb.values()) {
            if (v.docId === where.docId) {
              list.push(v);
            }
          }
          return list.sort((a, b) => b.versionNum - a.versionNum);
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          for (const v of versionDb.values()) {
            if (v.docId === where.docId) {
              if (where.versionNum && v.versionNum === where.versionNum) return v;
              if (where.id && v.id === where.id) return v;
            }
          }
          return null;
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.docId_versionNum.docId}_${where.docId_versionNum.versionNum}`;
          return versionDb.get(key) || null;
        }),
      },
      user: {
        findUnique: jest.fn(async ({ where }: any) => {
          return { id: where.id, username: 'Author1' };
        }),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VersionService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        { provide: DocumentPermissionGuard, useValue: mockGuard },
      ],
    }).compile();

    versionService = module.get<VersionService>(VersionService);
  });

  describe('Milestone Snapshot Creation', () => {
    it('creates new milestone snapshot and monotonically increments currentVersion', async () => {
      // Update doc content first
      const doc = docDb.get('doc-1');
      doc.contentMd = 'Header\nInitial text line 1\nSecond edit line 2\nCommon footer';

      const snapshot = await versionService.createSnapshot('doc-1', 'user-1', {
        changeNote: '新增第二行编辑',
      });

      expect(snapshot.versionNum).toBe(2);
      expect(snapshot.changeNote).toBe('新增第二行编辑');

      const updatedDoc = docDb.get('doc-1');
      expect(updatedDoc.currentVersion).toBe(2);

      const allVersions = await versionService.getVersions('doc-1');
      expect(allVersions).toHaveLength(2);
    });
  });

  describe('Myers Diff Calculation', () => {
    it('computes exact differences between two versions with add, delete, and retain chunks', async () => {
      // V1: Header\nInitial text line 1\nCommon footer
      // Add V2 with modification
      versionDb.set('doc-1_2', {
        id: 'ver-2',
        docId: 'doc-1',
        versionNum: 2,
        title: '版本受控核心方案',
        contentAst: { type: 'doc', content: [] },
        contentMd: 'Header\nModified text line 1\nCommon footer\nAppended new line',
        changeNote: 'V2',
        authorId: 'user-1',
        createdAt: new Date(),
      });

      const diff = await versionService.diffVersions('doc-1', 1, 2);

      expect(diff.baseVersion).toBe(1);
      expect(diff.targetVersion).toBe(2);
      expect(diff.diffChunks.length).toBeGreaterThan(0);

      const hasRetain = diff.diffChunks.some((c) => c.type === 'retain' && c.value.includes('Header'));
      const hasDelete = diff.diffChunks.some((c) => c.type === 'delete' && c.value.includes('Initial text line 1'));
      const hasAdd = diff.diffChunks.some((c) => c.type === 'add' && c.value.includes('Modified text line 1'));

      expect(hasRetain).toBe(true);
      expect(hasDelete).toBe(true);
      expect(hasAdd).toBe(true);
    });

    it('handles identical versions with retain chunk only', async () => {
      const { myersDiff } = await import('../../src/modules/version/myers-diff');
      const chunks = myersDiff('hello\nworld', 'hello\nworld');
      expect(chunks).toEqual([{ type: 'retain', value: 'hello\nworld' }]);
    });

    it('handles transition from empty text to non-empty and vice versa', async () => {
      const { myersDiff } = await import('../../src/modules/version/myers-diff');
      const addChunks = myersDiff('', 'created brand new');
      expect(addChunks).toEqual([{ type: 'add', value: 'created brand new' }]);

      const delChunks = myersDiff('delete all content', '');
      expect(delChunks).toEqual([{ type: 'delete', value: 'delete all content' }]);
    });
  });

  describe('Forward Rollback (Forward Append Principle)', () => {
    it('monotonically generates Vn+1, overwrites document content, retains full history without deletion, and publishes reset signal', async () => {
      // Current doc is at V3
      const doc = docDb.get('doc-1');
      doc.currentVersion = 3;
      doc.contentMd = 'Completely wrong content in V3';

      versionDb.set('doc-1_2', {
        id: 'ver-2',
        docId: 'doc-1',
        versionNum: 2,
        title: 'V2 Title',
        contentAst: {},
        contentMd: 'Intermediate V2',
        authorId: 'user-1',
        createdAt: new Date(),
      });

      versionDb.set('doc-1_3', {
        id: 'ver-3',
        docId: 'doc-1',
        versionNum: 3,
        title: 'V3 Title',
        contentAst: {},
        contentMd: 'Wrong V3',
        authorId: 'user-1',
        createdAt: new Date(),
      });

      expect(versionDb.size).toBe(3); // V1, V2, V3

      // Execute Forward Rollback to V1
      const result = await versionService.restoreVersion('doc-1', '1', 'user-1');

      // 1. Must produce V_{n+1} = V4
      expect(result.newVersion).toBe(4);

      // 2. Document table must be overwritten with V1 content and V4 currentVersion
      const restoredDoc = docDb.get('doc-1');
      expect(restoredDoc.currentVersion).toBe(4);
      expect(restoredDoc.contentMd).toBe('Header\nInitial text line 1\nCommon footer');

      // 3. Historical snapshots must NOT decrease; V4 snapshot added
      expect(versionDb.size).toBe(4);
      const v4Snapshot = versionDb.get('doc-1_4');
      expect(v4Snapshot).toBeDefined();
      expect(v4Snapshot.versionNum).toBe(4);
      expect(v4Snapshot.changeNote).toContain('回滚自历史版本 V1');

      // 4. Redis reset signal must be published
      expect(publishedEvents).toHaveLength(1);
      expect(publishedEvents[0].channel).toBe('channel:doc:reset');
      expect(publishedEvents[0].message.type).toBe('VERSION_RESTORED_RESET');
      expect(publishedEvents[0].message.newVersion).toBe(4);
    });

    it('rejects rollback if document is locked by another user with 403 Forbidden', async () => {
      const doc = docDb.get('doc-1');
      doc.isLocked = true;
      doc.lockedBy = 'user-lock-owner';

      await expect(
        versionService.restoreVersion('doc-1', '1', 'user-intruder'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects rollback from user without access with 404 Not Found', async () => {
      await expect(
        versionService.restoreVersion('doc-1', '1', 'user-stranger'),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects rollback from read-only viewer with 403 Forbidden', async () => {
      await expect(
        versionService.restoreVersion('doc-1', '1', 'user-viewer'),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
