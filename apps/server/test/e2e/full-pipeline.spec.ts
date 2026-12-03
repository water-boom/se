import { Test, TestingModule } from '@nestjs/testing';
import { HttpStatus, ConflictException, ForbiddenException } from '@nestjs/common';
import { BusinessException } from '../../src/common';
import { UserRole, DocPermission, SharePermission } from '@syncnote/shared';
import { AppModule } from '../../src/app.module';
import { AuthService } from '../../src/modules/auth/auth.service';
import { WorkspaceService } from '../../src/modules/workspace/workspace.service';
import { DocumentService } from '../../src/modules/document/document.service';
import { LockService } from '../../src/modules/lock/lock.service';
import { VersionService } from '../../src/modules/version/version.service';
import { ShareService } from '../../src/modules/share/share.service';
import { CommentService } from '../../src/modules/comment/comment.service';
import { ExportService } from '../../src/modules/export/export.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { TrashService } from '../../src/modules/trash/trash.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';

describe('SyncNote Full-Pipeline End-to-End Smoke & Acceptance (Task-24)', () => {
  let authService: AuthService;
  let workspaceService: WorkspaceService;
  let documentService: DocumentService;
  let lockService: LockService;
  let versionService: VersionService;
  let shareService: ShareService;
  let commentService: CommentService;
  let exportService: ExportService;
  let auditService: AuditService;
  let trashService: TrashService;

  // In-memory data store for E2E pipeline
  const users: any[] = [];
  const workspaces: any[] = [];
  const workspaceMembers: any[] = [];
  const documents: any[] = [];
  const versions: any[] = [];
  const shares: any[] = [];
  const comments: any[] = [];
  const auditLogs: any[] = [];
  const redisMap = new Map<string, string>();

  const mockPrisma: any = {
    $queryRaw: jest.fn(async () => []),
    attachment: { findMany: jest.fn(async () => []) },
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    user: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id) return users.find((u) => u.id === where.id) || null;
        if (where.email) return users.find((u) => u.email.toLowerCase() === where.email.toLowerCase()) || null;
        return null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const newUser = {
          id: `user_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        users.push(newUser);
        return newUser;
      }),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        let existing = null;
        if (where.id) existing = users.find((u) => u.id === where.id);
        if (!existing && where.email) existing = users.find((u) => u.email.toLowerCase() === where.email.toLowerCase());
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const created = { id: where.id || `user_${Date.now()}`, createdAt: new Date(), updatedAt: new Date(), ...create };
        users.push(created);
        return created;
      }),
    },
    workspace: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id) return workspaces.find((w) => w.id === where.id) || null;
        if (where.slug) return workspaces.find((w) => w.slug === where.slug) || null;
        return null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const newWs = { id: `ws_${Date.now()}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        workspaces.push(newWs);
        return newWs;
      }),
    },
    workspaceMember: {
      create: jest.fn(async ({ data, include }: any) => {
        const user = users.find((u) => u.id === data.userId);
        const member = { id: `mem_${Date.now()}`, createdAt: new Date(), ...data, ...(include?.user ? { user } : {}) };
        workspaceMembers.push(member);
        return member;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.workspaceId_userId) {
          return (
            workspaceMembers.find(
              (m) =>
                m.workspaceId === where.workspaceId_userId.workspaceId &&
                m.userId === where.workspaceId_userId.userId,
            ) || null
          );
        }
        return null;
      }),
      findMany: jest.fn(async ({ where }: any) => {
        return workspaceMembers.filter((m) => {
          if (where.workspaceId && m.workspaceId !== where.workspaceId) return false;
          if (where.userId && m.userId !== where.userId) return false;
          return true;
        });
      }),
    },
    document: {
      findUnique: jest.fn(async ({ where }: any) => {
        return documents.find((d) => d.id === where.id) || null;
      }),
      findMany: jest.fn(async ({ where }: any) => {
        return documents.filter((d) => {
          if (where.workspaceId && d.workspaceId !== where.workspaceId) return false;
          if (where.parentId !== undefined && d.parentId !== where.parentId) return false;
          if (where.isDeleted !== undefined && d.isDeleted !== where.isDeleted) return false;
          if (where.isRestricted !== undefined && d.isRestricted !== where.isRestricted) return false;
          if (where.id) {
            if (typeof where.id === 'string' && d.id !== where.id) return false;
            if (where.id.not && d.id === where.id.not) return false;
            if (where.id.in && !where.id.in.includes(d.id)) return false;
          }
          if (where.treePath) {
            if (where.treePath.startsWith && !d.treePath.startsWith(where.treePath.startsWith)) return false;
          }
          return true;
        });
      }),
      findFirst: jest.fn(async ({ where, orderBy }: any) => {
        const matches = documents.filter((d) => {
          if (where.workspaceId && d.workspaceId !== where.workspaceId) return false;
          if (where.parentId !== undefined && d.parentId !== where.parentId) return false;
          if (where.isDeleted !== undefined && d.isDeleted !== where.isDeleted) return false;
          return true;
        });
        return matches[0] || null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const newDoc = {
          id: `doc_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          contentAst: {},
          contentMd: '',
          currentVersion: 1,
          isRestricted: false,
          isLocked: false,
          lockedBy: null,
          isDeleted: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        documents.push(newDoc);
        return newDoc;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const doc = documents.find((d) => d.id === where.id);
        if (!doc) throw new Error('Document not found');
        Object.assign(doc, data, { updatedAt: new Date() });
        return doc;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const doc of documents) {
          if (where.workspaceId && doc.workspaceId !== where.workspaceId) continue;
          if (where.treePath && where.treePath.startsWith && !doc.treePath.startsWith(where.treePath.startsWith)) continue;
          Object.assign(doc, data, { updatedAt: new Date() });
          count++;
        }
        return { count };
      }),
    },
    documentAcl: {
      findMany: jest.fn(async ({ where }: any) => []),
      findUnique: jest.fn(async () => null),
    },
    documentVersion: {
      create: jest.fn(async ({ data }: any) => {
        const v = { id: `ver_${Date.now()}`, createdAt: new Date(), ...data };
        versions.push(v);
        return v;
      }),
      findMany: jest.fn(async ({ where }: any) => {
        return versions.filter((v) => v.docId === where.docId);
      }),
    },
    documentShare: {
      create: jest.fn(async ({ data }: any) => {
        const share = { id: `share_${Date.now()}`, createdAt: new Date(), ...data };
        shares.push(share);
        return share;
      }),
      findUnique: jest.fn(async ({ where, include }: any) => {
        let share: any = null;
        const token = where.shareToken || where.token;
        if (token) share = shares.find((s) => s.shareToken === token || s.token === token) || null;
        if (where.id) share = shares.find((s) => s.id === where.id) || null;
        if (share && include?.document) {
          const doc = documents.find((d) => d.id === share.docId);
          return { ...share, document: doc };
        }
        return share;
      }),
    },
    comment: {
      create: jest.fn(async ({ data }: any) => {
        const comment = { id: `c_${Date.now()}_${Math.random().toString(36).substring(7)}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        comments.push(comment);
        return comment;
      }),
      findMany: jest.fn(async ({ where }: any) => {
        return comments
          .filter((c) => {
            if (where.docId && c.docId !== where.docId) return false;
            return true;
          })
          .map((c) => {
            const author = users.find((u) => u.id === c.authorId);
            return {
              ...c,
              author: { username: author?.username || 'Unknown', avatarUrl: author?.avatarUrl || null },
            };
          });
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        const c = comments.find((item) => item.id === where.id);
        if (!c) return null;
        const author = users.find((u) => u.id === c.authorId);
        return {
          ...c,
          author: { username: author?.username || 'Unknown', avatarUrl: author?.avatarUrl || null },
        };
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const c = comments.find((item) => item.id === where.id);
        if (!c) throw new Error('Comment not found');
        Object.assign(c, data, { updatedAt: new Date() });
        return c;
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        let count = 0;
        if (where.id && where.id.in) {
          for (let i = comments.length - 1; i >= 0; i--) {
            if (where.id.in.includes(comments[i].id)) {
              comments.splice(i, 1);
              count++;
            }
          }
        }
        return { count };
      }),
    },
    auditLog: {
      create: jest.fn(async ({ data }: any) => {
        const log = { id: `audit_${Date.now()}`, createdAt: new Date(), ...data };
        auditLogs.push(log);
        return log;
      }),
      findMany: jest.fn(async ({ where, orderBy }: any) => {
        const filtered = auditLogs.filter((l) => l.workspaceId === where.workspaceId);
        if (orderBy?.createdAt === 'desc') {
          return [...filtered].reverse();
        }
        return filtered;
      }),
    },
    $transaction: jest.fn(async (callback: any) => {
      if (typeof callback === 'function') {
        return callback(mockPrisma);
      }
      if (Array.isArray(callback)) {
        return Promise.all(callback);
      }
      return callback;
    }),
  };

  const mockRedis: any = {
    set: jest.fn(async (key: string, value: string, ...args: any[]) => {
      if (args.includes('NX') && redisMap.has(key)) {
        return null;
      }
      redisMap.set(key, value);
      return 'OK';
    }),
    get: jest.fn(async (key: string) => {
      return redisMap.get(key) || null;
    }),
    del: jest.fn(async (key: string) => {
      const existed = redisMap.has(key);
      redisMap.delete(key);
      return existed ? 1 : 0;
    }),
    expire: jest.fn(async () => 1),
    publish: jest.fn(async () => 1),
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .overrideProvider(RedisService)
      .useValue(mockRedis)
      .compile();

    authService = moduleRef.get<AuthService>(AuthService);
    workspaceService = moduleRef.get<WorkspaceService>(WorkspaceService);
    documentService = moduleRef.get<DocumentService>(DocumentService);
    lockService = moduleRef.get<LockService>(LockService);
    versionService = moduleRef.get<VersionService>(VersionService);
    shareService = moduleRef.get<ShareService>(ShareService);
    commentService = moduleRef.get<CommentService>(CommentService);
    exportService = moduleRef.get<ExportService>(ExportService);
    auditService = moduleRef.get<AuditService>(AuditService);
    trashService = moduleRef.get<TrashService>(TrashService);
  });

  describe('Full Lifecycle E2E Smoke: "Register -> Workspace -> Tree -> Lock -> Edit -> Snapshot -> Share -> Comment -> Export -> Audit"', () => {
    let aliceUser: any;
    let bobUser: any;
    let workspace: any;
    let rootDoc: any;
    let childDoc: any;
    let shareRecord: any;

    it('Step 1: User Registration & Authentication (FR-01)', async () => {
      // Register Alice (Space Owner)
      aliceUser = await authService.register({
        email: 'alice@syncnote.io',
        password: 'Password123!',
        username: 'Alice Smith',
      });
      expect(aliceUser).toBeDefined();
      expect(aliceUser.user.email).toBe('alice@syncnote.io');
      expect(aliceUser.tokens.accessToken).toBeDefined();

      // Register Bob (Collaborator)
      bobUser = await authService.register({
        email: 'bob@syncnote.io',
        password: 'Password123!',
        username: 'Bob Jones',
      });
      expect(bobUser).toBeDefined();
      expect(bobUser.user.email).toBe('bob@syncnote.io');
    });

    it('Step 2: Workspace Creation & Member Invitation (FR-02)', async () => {
      // Alice creates workspace
      workspace = await workspaceService.create(aliceUser.user.id, {
        name: 'SyncNote Engineering',
        slug: 'syncnote-eng',
      });
      expect(workspace).toBeDefined();
      expect(workspace.name).toBe('SyncNote Engineering');
      expect(workspace.role).toBe(UserRole.OWNER);

      // Alice invites Bob as EDITOR
      const member = await workspaceService.addMember(workspace.id, aliceUser.user.id, {
        email: 'bob@syncnote.io',
        role: UserRole.EDITOR,
      });
      expect(member).toBeDefined();
      expect(member.role).toBe(UserRole.EDITOR);
    });

    it('Step 3: Document Page Tree Creation & Materialized Path (FR-03, FR-04)', async () => {
      // Create root document
      rootDoc = await documentService.create(aliceUser.user.id, {
        workspaceId: workspace.id,
        title: 'Project Architecture Whitepaper',
        parentId: undefined,
      });
      expect(rootDoc).toBeDefined();
      expect(rootDoc.title).toBe('Project Architecture Whitepaper');
      expect(rootDoc.treePath).toBe(`/${rootDoc.id}/`);

      // Create child document under root
      childDoc = await documentService.create(aliceUser.user.id, {
        workspaceId: workspace.id,
        title: 'Database & CRDT Strategy',
        parentId: rootDoc.id,
      });
      expect(childDoc).toBeDefined();
      expect(childDoc.parentId).toBe(rootDoc.id);
      expect(childDoc.treePath).toBe(`/${rootDoc.id}/${childDoc.id}/`);
    });

    it('Step 4: Persistent Freeze Lock Governance Management (FR-06)', async () => {
      // Alice enables freeze lock with optional reason
      const lockRes = await lockService.acquireLock(rootDoc.id, aliceUser.user.id, 'v1.0 评审定稿');
      expect(lockRes.isLocked).toBe(true);
      expect(lockRes.lockedBy).toBe(aliceUser.user.id);
      expect(lockRes.lockReason).toBe('v1.0 评审定稿');

      // While frozen, locking again throws ConflictException and Bob cannot unlock Alice's freeze lock
      await expect(
        lockService.acquireLock(rootDoc.id, bobUser.user.id),
      ).rejects.toThrow(ConflictException);
      await expect(
        lockService.unlock(rootDoc.id, bobUser.user.id),
      ).rejects.toThrow(ForbiddenException);

      // Alice unlocks
      const unlockRes = await lockService.unlock(rootDoc.id, aliceUser.user.id);
      expect(unlockRes).toBe(true);
    });

    it('Step 5: Document Content Editing & Milestone Version Snapshot (FR-08)', async () => {
      // Update document title and content
      await documentService.updateTitle(rootDoc.id, aliceUser.user.id, {
        title: 'SyncNote Core V2 Whitepaper',
      });
      const updatedDoc = documents.find((d) => d.id === rootDoc.id);
      expect(updatedDoc.title).toBe('SyncNote Core V2 Whitepaper');

      updatedDoc.contentMd = '# SyncNote Core Architecture\n\nHigh availability document system.';

      // Create milestone snapshot
      const snapshot = await versionService.createSnapshot(rootDoc.id, aliceUser.user.id, {
        changeNote: 'Milestone v1.0 release candidate',
      });
      expect(snapshot).toBeDefined();
      expect(snapshot.versionNum).toBe(2);
      expect(snapshot.changeNote).toBe('Milestone v1.0 release candidate');
    });

    it('Step 6: Controlled Public Share with Anti-Export Rule (FR-12, FR-13)', async () => {
      // Alice generates a controlled share link with allowExport = false
      shareRecord = await shareService.createShare(rootDoc.id, aliceUser.user.id, {
        permission: SharePermission.COMMENT,
        allowExport: false,
        password: 'SharePassword99!',
      });
      expect(shareRecord).toBeDefined();
      expect(shareRecord.allowExport).toBe(false);
      expect(shareRecord.permission).toBe(SharePermission.COMMENT);

      // Verify guest verification with correct password
      const verifiedGuest = await shareService.verifySharePassword(shareRecord.shareToken, 'SharePassword99!');
      expect(verifiedGuest.shareAccessToken).toBeDefined();
      expect(verifiedGuest.allowExport).toBe(false);
    });

    it('Step 7: Inline Comments & Threaded Discussion Tree (FR-10)', async () => {
      // Guest creates an inline comment
      const rootComment = await commentService.createComment(
        rootDoc.id,
        {
          id: 'share_guest_101',
          username: '访客',
          isShareGuest: true,
          sharePayload: {
            docId: rootDoc.id,
            permission: SharePermission.COMMENT,
            shareToken: shareRecord.shareToken,
            allowExport: false,
          },
        },
        {
          content: 'Should we specify Redis clustering here?',
          anchorMarkId: 'mark_heading_1',
        },
      );
      expect(rootComment).toBeDefined();
      expect(rootComment.content).toBe('Should we specify Redis clustering here?');
      expect(rootComment.anchorMarkId).toBe('mark_heading_1');

      // Alice replies to the comment (threaded reply)
      const replyComment = await commentService.createComment(
        rootDoc.id,
        {
          id: aliceUser.user.id,
          username: aliceUser.user.username,
        },
        {
          content: 'Yes, multi-node Sentinel is planned for Phase 2.',
          parentId: rootComment.id,
        },
      );
      expect(replyComment).toBeDefined();
      expect(replyComment.parentId).toBe(rootComment.id);

      // Query comment tree
      const commentTree = await commentService.getCommentsByDoc(rootDoc.id, {
        id: aliceUser.user.id,
      });
      expect(commentTree.length).toBe(1);
      expect(commentTree[0].replies).toBeDefined();
      expect(commentTree[0].replies!.length).toBe(1);
      expect(commentTree[0].replies![0].content).toContain('multi-node Sentinel');

      // Resolve comment
      const resolved = await commentService.resolveComment(
        rootComment.id,
        {
          id: aliceUser.user.id,
        },
        { isResolved: true },
      );
      expect(resolved.isResolved).toBe(true);
    });

    it('Step 8: Document Export & Anti-Export Iron Rule Enforcement (FR-18)', async () => {
      // Alice (Owner) exports document as Markdown
      const mdExport = await exportService.exportDocument(rootDoc.id, 'markdown', {
        id: aliceUser.user.id,
      });
      expect(mdExport.contentType).toBe('text/markdown; charset=utf-8');
      expect(mdExport.buffer.toString('utf-8')).toContain('# SyncNote Core Architecture');

      // Alice exports document as HTML
      const htmlExport = await exportService.exportDocument(rootDoc.id, 'html', {
        id: aliceUser.user.id,
      });
      expect(htmlExport.contentType).toBe('text/html; charset=utf-8');
      expect(htmlExport.buffer.toString('utf-8')).toContain('<!DOCTYPE html>');

      // Share guest (with allowExport = false) attempts to export -> MUST throw 403 Forbidden
      await expect(
        exportService.exportDocument(rootDoc.id, 'markdown', {
          id: 'share_guest_101',
          username: '访客',
          isShareGuest: true,
          sharePayload: {
            docId: rootDoc.id,
            permission: SharePermission.COMMENT,
            shareToken: shareRecord.shareToken,
            allowExport: false,
          },
        }),
      ).rejects.toThrow(
        new BusinessException(HttpStatus.FORBIDDEN, '该受控外链已被分享人禁止本地离线导出'),
      );
    });

    it('Step 9: Audit Log Tracking & Query (FR-19)', async () => {
      // Record an audit log
      await auditService.recordLog({
        workspaceId: workspace.id,
        docId: rootDoc.id,
        userId: aliceUser.user.id,
        action: 'DOC_TITLE_UPDATE',
        details: { oldTitle: 'Project Architecture Whitepaper', newTitle: 'SyncNote Core V2 Whitepaper' },
      });

      // Query audit logs for workspace
      const logs = await auditService.getWorkspaceAuditLogs(workspace.id);
      expect(logs.length).toBeGreaterThanOrEqual(1);
      expect(logs[0].action).toBe('DOC_TITLE_UPDATE');
      expect(logs[0].workspaceId).toBe(workspace.id);
    });

    it('Step 10: Soft Delete & Orphan Safe-Rescue Mechanism (FR-05, BR-06)', async () => {
      // Soft-delete parent root document
      await trashService.softDelete(rootDoc.id, aliceUser.user.id);
      const rootInDb = documents.find((d) => d.id === rootDoc.id);
      expect(rootInDb.isDeleted).toBe(true);

      // Restore child document when parent is in trash -> Orphan safe-rescue assigns to workspace root
      const restored = await trashService.restoreDocument(childDoc.id, aliceUser.user.id);
      expect(restored.isDeleted).toBe(false);
      expect(restored.parentId).toBeNull();
      expect(restored.treePath).toBe(`/${childDoc.id}/`);
    });
  });
});
