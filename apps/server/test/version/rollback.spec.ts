import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { VersionService } from '../../src/modules/version/version.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { UserRole } from '@syncnote/shared';

describe('Task-18: Version Snapshot, Myers Diff & Forward Rollback (rollback.spec.ts)', () => {
  let versionService: VersionService;
  let mockPrisma: any;
  let mockRedis: any;

  const docDb = new Map<string, any>();
  const versionDb = new Map<string, any>();
  const publishedEvents: Array<{ channel: string; message: any }> = [];

  beforeEach(async () => {
    docDb.clear();
    versionDb.clear();
    publishedEvents.length = 0;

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
      treePath: '/doc-1/',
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
      $queryRaw: jest.fn(async () => []),
      $transaction: jest.fn(async (promises: any[]) => {
        if (typeof promises === 'function') return (promises as any)(mockPrisma);
        return Promise.all(promises);
      }),
      document: {
        findUnique: jest.fn(async ({ where }: any) => {
          return docDb.get(where.id) || null;
        }),
        findMany: jest.fn(async ({ where }: any) => [...docDb.values()].filter(
          (doc) => where.id.in.includes(doc.id) && doc.isRestricted,
        )),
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
      workspaceMember: {
        findUnique: jest.fn(async ({ where }: any) => {
          const { workspaceId, userId } = where.workspaceId_userId;
          const roles: Record<string, UserRole> = {
            'user-1': UserRole.OWNER,
            'user-editor': UserRole.EDITOR,
            'user-viewer': UserRole.VIEWER,
            'user-2': UserRole.EDITOR,
          };
          return workspaceId === 'ws-1' && roles[userId] ? { role: roles[userId] } : null;
        }),
      },
      documentAcl: { findUnique: jest.fn(async () => null) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VersionService,
        DocumentPermissionGuard,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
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

      const allVersions = await versionService.getVersions('doc-1', 'user-1');
      expect(allVersions).toHaveLength(2);
    });
  });

  describe('Myers Diff Calculation', () => {
    it('compares a snapshot with the current document without creating a version', async () => {
      const document = docDb.get('doc-1');
      document.contentMd = 'Header\nA saved edit after the snapshot';
      const count = versionDb.size;
      const diff = await versionService.diffVersions('doc-1', 1, 'current', 'user-1');
      expect(diff.targetVersion).toBe('current');
      expect(diff.diffChunks.some((chunk) => chunk.type === 'add' && chunk.value.includes('A saved edit'))).toBe(true);
      expect(versionDb.size).toBe(count);
    });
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

      const diff = await versionService.diffVersions('doc-1', 1, 2, 'user-1');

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

      // Execute Forward Rollback to V1 (auto-backs up unsaved V3 delta as V4, then writes V5)
      const result = await versionService.restoreVersion('doc-1', '1', 'user-1');

      // 1. Must auto-backup V4 and produce V5
      expect(result.newVersion).toBe(5);
      expect(result.collabRevision).toBeDefined();

      // 2. Document table must be overwritten with V1 content and V5 currentVersion
      const restoredDoc = docDb.get('doc-1');
      expect(restoredDoc.currentVersion).toBe(5);
      expect(restoredDoc.contentMd).toBe('Header\nInitial text line 1\nCommon footer');

      // 3. Historical snapshots must NOT decrease; auto-backup V4 + restored V5 added
      expect(versionDb.size).toBe(5);
      const v5Snapshot = versionDb.get('doc-1_5');
      expect(v5Snapshot).toBeDefined();
      expect(v5Snapshot.versionNum).toBe(5);
      expect(v5Snapshot.changeNote).toContain('回滚自历史版本 V1');

      // 4. Redis reset signal must be published
      expect(publishedEvents).toHaveLength(1);
      expect(publishedEvents[0].channel).toBe('channel:doc:reset');
      expect(publishedEvents[0].message.type).toBe('VERSION_RESTORED_RESET');
      expect(publishedEvents[0].message.newVersion).toBe(5);
    });

    it('rejects rollback if document is locked by another user with 403 Forbidden', async () => {
      const doc = docDb.get('doc-1');
      doc.isLocked = true;
      doc.lockedBy = 'user-lock-owner';

      await expect(
        versionService.restoreVersion('doc-1', '1', 'user-2'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Version permissions', () => {
    it('strictly hides version history and diff from VIEWER members (BR-04 isolation)', async () => {
      await expect(versionService.getVersions('doc-1', 'user-viewer')).rejects.toThrow(ForbiddenException);
      await expect(versionService.getVersionDetail('doc-1', '1', 'user-viewer')).rejects.toThrow(ForbiddenException);
      await expect(versionService.diffVersions('doc-1', 1, 1, 'user-viewer')).rejects.toThrow(ForbiddenException);
      await expect(versionService.createSnapshot('doc-1', 'user-viewer', {})).rejects.toThrow(ForbiddenException);
      await expect(versionService.restoreVersion('doc-1', '1', 'user-viewer')).rejects.toThrow(ForbiddenException);
    });

    it('hides all history and blocks changes for a non-member or share guest', async () => {
      for (const userId of ['external', 'guest_token']) {
        await expect(versionService.getVersions('doc-1', userId)).rejects.toThrow(NotFoundException);
        await expect(versionService.getVersionDetail('doc-1', '1', userId)).rejects.toThrow(NotFoundException);
        await expect(versionService.diffVersions('doc-1', 1, 1, userId)).rejects.toThrow(NotFoundException);
        await expect(versionService.createSnapshot('doc-1', userId, {})).rejects.toThrow(NotFoundException);
        await expect(versionService.restoreVersion('doc-1', '1', userId)).rejects.toThrow(NotFoundException);
      }
      expect(versionDb.size).toBe(1);
      expect(docDb.get('doc-1').currentVersion).toBe(1);
    });

    it('honors restricted-document ACL before allowing version access', async () => {
      docDb.get('doc-1').isRestricted = true;
      await expect(versionService.getVersions('doc-1', 'user-editor')).rejects.toThrow(NotFoundException);
      await expect(versionService.restoreVersion('doc-1', '1', 'user-editor')).rejects.toThrow(NotFoundException);
      mockPrisma.documentAcl.findUnique.mockResolvedValue({ permission: 'READ' });
      await expect(versionService.getVersions('doc-1', 'user-editor')).rejects.toThrow(ForbiddenException);
      await expect(versionService.restoreVersion('doc-1', '1', 'user-editor')).rejects.toThrow(ForbiddenException);
    });
  });
});
