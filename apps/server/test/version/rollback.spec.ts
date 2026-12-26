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
  const collabStateDb = new Map<string, { collabRevision: string; yjsState: Buffer | null }>();
  const publishedEvents: Array<{ channel: string; message: any }> = [];

  beforeEach(async () => {
    docDb.clear();
    versionDb.clear();
    collabStateDb.clear();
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
    collabStateDb.set('doc-1', {
      collabRevision: 'before-restore',
      yjsState: Buffer.from([1, 2, 3]),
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
        findFirst: jest.fn(async ({ where, orderBy, select }: any) => {
          const candidates = [...versionDb.values()].filter(
            (v) => v.docId === where.docId &&
              (where.versionNum === undefined || v.versionNum === where.versionNum) &&
              (where.id === undefined || v.id === where.id),
          );
          if (orderBy?.versionNum === 'desc') {
            candidates.sort((a, b) => b.versionNum - a.versionNum);
          }
          const found = candidates[0];
          return found && select
            ? Object.fromEntries(Object.keys(select).map((key) => [key, found[key]]))
            : found || null;
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.docId_versionNum.docId}_${where.docId_versionNum.versionNum}`;
          return versionDb.get(key) || null;
        }),
      },
      documentCollabState: {
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const current = collabStateDb.get(where.docId);
          const next = current ? { ...current, ...update } : create;
          collabStateDb.set(where.docId, next);
          return next;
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
    it('backs up committed title and body before restoring the selected version into current and new history', async () => {
      const historical = versionDb.get('doc-1_1');
      const durableContent = {
        title: '当前说明书',
        contentAst: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: '最后一次已保存的正文' }] }],
        },
        contentMd: '最后一次已保存的正文',
      };
      Object.assign(docDb.get('doc-1'), durableContent, { currentVersion: 3 });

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

      const originalHistory = [...versionDb.values()].map((snapshot) => ({ ...snapshot }));

      const result = await versionService.restoreVersion('doc-1', historical.id, 'user-1');

      expect(result.newVersion).toBe(5);
      expect(result.collabRevision).not.toBe('before-restore');
      expect(versionDb.size).toBe(5);
      for (const snapshot of originalHistory) {
        expect(versionDb.get(`doc-1_${snapshot.versionNum}`)).toEqual(snapshot);
      }
      expect(versionDb.get('doc-1_4')).toMatchObject({
        ...durableContent,
        versionNum: 4,
        changeNote: '恢复至 V1 前自动备份',
      });
      const { title, contentAst, contentMd } = historical;
      const restoredContent = { title, contentAst, contentMd };
      expect(docDb.get('doc-1')).toMatchObject({ ...restoredContent, currentVersion: 5 });
      expect(versionDb.get('doc-1_5')).toMatchObject({
        ...restoredContent,
        versionNum: 5,
        changeNote: '回滚自历史版本 V1',
      });
      expect(mockPrisma.documentVersion.findMany).not.toHaveBeenCalled();
      expect(collabStateDb.get('doc-1')).toEqual({
        yjsState: null,
        collabRevision: result.collabRevision,
      });
      expect(publishedEvents).toEqual([{
        channel: 'channel:doc:reset',
        message: {
          type: 'VERSION_RESTORED_RESET',
          docId: 'doc-1',
          newVersion: 5,
          collabRevision: result.collabRevision,
        },
      }]);
    });

    it('adds exactly one version when the committed document matches the latest snapshot', async () => {
      const doc = docDb.get('doc-1');
      doc.contentAst = { content: doc.contentAst.content, type: 'doc' };

      const result = await versionService.restoreVersion('doc-1', '1', 'user-1');

      expect(result.newVersion).toBe(2);
      expect([...versionDb.values()].map((version) => version.versionNum)).toEqual([1, 2]);
      expect(versionDb.get('doc-1_2').changeNote).toBe('回滚自历史版本 V1');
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

    it('treats malformed version identifiers like 1.5 or Infinity as IDs (404, not 500)', async () => {
      await expect(versionService.getVersionDetail('doc-1', '1.5', 'user-1')).rejects.toThrow(NotFoundException);
      await expect(versionService.getVersionDetail('doc-1', 'Infinity', 'user-1')).rejects.toThrow(NotFoundException);
      await expect(versionService.restoreVersion('doc-1', '9999999999999', 'user-1')).rejects.toThrow(NotFoundException);
    });
  });
});
