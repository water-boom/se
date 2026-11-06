import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { PrismaService } from '../../src/prisma/prisma.service';
import { DocPermission, UserRole } from '@syncnote/shared';

describe('Task-19: 3-Level Permission Guard & Tree Gatekeeper (permission.spec.ts)', () => {
  let guard: DocumentPermissionGuard;
  let mockPrisma: any;

  const docDb = new Map<string, any>();
  const memberDb = new Map<string, any>();
  const aclDb = new Map<string, any>();

  beforeEach(async () => {
    docDb.clear();
    memberDb.clear();
    aclDb.clear();

    mockPrisma = {
      document: {
        findUnique: jest.fn(async ({ where }: any) => {
          return docDb.get(where.id) || null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          const list: any[] = [];
          const ids = where.id?.in || [];
          for (const id of ids) {
            const d = docDb.get(id);
            if (d && (!where.isRestricted || d.isRestricted)) {
              list.push(d);
            }
          }
          return list;
        }),
      },
      documentShare: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.shareToken === 'revoked-token') return null;
          if (where.shareToken === 'expired-token') {
            return { shareToken: 'expired-token', expiresAt: new Date(Date.now() - 10000) };
          }
          return { shareToken: where.shareToken, expiresAt: null };
        }),
      },
      workspaceMember: {
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`;
          return memberDb.get(key) || null;
        }),
      },
      documentAcl: {
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.docId_userId.docId}_${where.docId_userId.userId}`;
          return aclDb.get(key) || null;
        }),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DocumentPermissionGuard,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    guard = module.get<DocumentPermissionGuard>(DocumentPermissionGuard);
  });

  describe('Priority 1: Share Token Credential (Fix !userId defect)', () => {
    it('grants READ access to anonymous guest with valid share token', async () => {
      docDb.set('doc-1', { id: 'doc-1', workspaceId: 'ws-1', isDeleted: false, treePath: '/doc-1/' });

      const perm = await guard.resolveEffectivePermission('doc-1', undefined, {
        docId: 'doc-1',
        permission: 'READ',
      });

      expect(perm).toBe(DocPermission.READ);
    });

    it('grants READ access to authenticated user carrying share token (no !userId blockage)', async () => {
      docDb.set('doc-1', { id: 'doc-1', workspaceId: 'ws-1', isDeleted: false, treePath: '/doc-1/' });

      const perm = await guard.resolveEffectivePermission(
        'doc-1',
        { userId: 'logged-in-user-without-ws-role' },
        { docId: 'doc-1', permission: 'READ' },
      );

      expect(perm).toBe(DocPermission.READ);
    });

    it('rejects access if shareToken was revoked in database', async () => {
      docDb.set('doc-1', { id: 'doc-1', workspaceId: 'ws-1', isDeleted: false, treePath: '/doc-1/' });

      const perm = await guard.resolveEffectivePermission(
        'doc-1',
        { userId: 'logged-in-user-without-ws-role' },
        { docId: 'doc-1', permission: 'READ', shareToken: 'revoked-token' },
      );

      expect(perm).toBe(DocPermission.NONE);
    });

    it('rejects access if shareToken is expired in database', async () => {
      docDb.set('doc-1', { id: 'doc-1', workspaceId: 'ws-1', isDeleted: false, treePath: '/doc-1/' });

      const perm = await guard.resolveEffectivePermission(
        'doc-1',
        { userId: 'logged-in-user-without-ws-role' },
        { docId: 'doc-1', permission: 'READ', shareToken: 'expired-token' },
      );

      expect(perm).toBe(DocPermission.NONE);
    });
  });

  describe('Priority 2: Workspace OWNER Privilege', () => {
    it('unconditionally grants OWNER permission even if document is restricted and owner is not in ACL', async () => {
      docDb.set('doc-secret', {
        id: 'doc-secret',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: true,
        treePath: '/doc-secret/',
      });

      memberDb.set('ws-1_user-owner', {
        workspaceId: 'ws-1',
        userId: 'user-owner',
        role: UserRole.OWNER,
      });

      const perm = await guard.resolveEffectivePermission('doc-secret', { userId: 'user-owner' });
      expect(perm).toBe(DocPermission.OWNER);
    });
  });

  describe('Priority 3: Bottom-up Nearest Ancestor ACL Resolution (Tree Gatekeeper)', () => {
    it('inherits workspace default role when neither doc nor ancestors are restricted', async () => {
      docDb.set('doc-normal', {
        id: 'doc-normal',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: false,
        treePath: '/doc-normal/',
      });

      memberDb.set('ws-1_user-editor', {
        workspaceId: 'ws-1',
        userId: 'user-editor',
        role: UserRole.EDITOR,
      });

      memberDb.set('ws-1_user-viewer', {
        workspaceId: 'ws-1',
        userId: 'user-viewer',
        role: UserRole.VIEWER,
      });

      expect(await guard.resolveEffectivePermission('doc-normal', { userId: 'user-editor' })).toBe(
        DocPermission.EDIT,
      );
      expect(await guard.resolveEffectivePermission('doc-normal', { userId: 'user-viewer' })).toBe(
        DocPermission.READ,
      );
    });

    it('blocks access when parent is restricted and user is not in parent ACL whitelist', async () => {
      // Tree: /root/parent/child/
      docDb.set('root', { id: 'root', workspaceId: 'ws-1', isDeleted: false, isRestricted: false });
      docDb.set('parent', { id: 'parent', workspaceId: 'ws-1', isDeleted: false, isRestricted: true });
      docDb.set('child', {
        id: 'child',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: false,
        treePath: '/root/parent/child/',
      });

      memberDb.set('ws-1_user-alice', {
        workspaceId: 'ws-1',
        userId: 'user-alice',
        role: UserRole.EDITOR,
      });

      // Alice is not in parent's ACL
      const perm = await guard.resolveEffectivePermission('child', { userId: 'user-alice' });
      expect(perm).toBe(DocPermission.NONE);
    });

    it('allows access when user is granted in nearest restricted parent ACL whitelist', async () => {
      docDb.set('root', { id: 'root', workspaceId: 'ws-1', isDeleted: false, isRestricted: false });
      docDb.set('parent', { id: 'parent', workspaceId: 'ws-1', isDeleted: false, isRestricted: true });
      docDb.set('child', {
        id: 'child',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: false,
        treePath: '/root/parent/child/',
      });

      memberDb.set('ws-1_user-alice', {
        workspaceId: 'ws-1',
        userId: 'user-alice',
        role: UserRole.EDITOR,
      });

      // Grant Alice EDIT on parent
      aclDb.set('parent_user-alice', {
        docId: 'parent',
        userId: 'user-alice',
        permission: 'EDIT',
      });

      const perm = await guard.resolveEffectivePermission('child', { userId: 'user-alice' });
      expect(perm).toBe(DocPermission.EDIT);
    });

    it('respects nearest restricted node precedence when both parent and child are restricted', async () => {
      docDb.set('parent', { id: 'parent', workspaceId: 'ws-1', isDeleted: false, isRestricted: true });
      docDb.set('child', {
        id: 'child',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: true,
        treePath: '/parent/child/',
      });

      memberDb.set('ws-1_user-bob', {
        workspaceId: 'ws-1',
        userId: 'user-bob',
        role: UserRole.EDITOR,
      });

      // Bob is on parent ACL, but NOT on child ACL
      aclDb.set('parent_user-bob', {
        docId: 'parent',
        userId: 'user-bob',
        permission: 'EDIT',
      });

      // Nearest restricted node is 'child'. Because Bob is not on 'child' ACL, must return NONE!
      const perm = await guard.resolveEffectivePermission('child', { userId: 'user-bob' });
      expect(perm).toBe(DocPermission.NONE);
    });
  });

  describe('Safe 404 Obfuscation in canActivate', () => {
    it('throws NotFoundException (404) instead of 403 when user has no permission', async () => {
      docDb.set('doc-secret', {
        id: 'doc-secret',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: true,
        treePath: '/doc-secret/',
      });

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            params: { docId: 'doc-secret' },
            user: { id: 'unauthorized-user' },
          }),
        }),
      } as unknown as ExecutionContext;

      await expect(guard.canActivate(mockContext)).rejects.toThrow(NotFoundException);
    });

    it('throws NotFoundException (404) when document is soft deleted', async () => {
      docDb.set('doc-deleted', {
        id: 'doc-deleted',
        workspaceId: 'ws-1',
        isDeleted: true,
        treePath: '/doc-deleted/',
      });

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            params: { docId: 'doc-deleted' },
            user: { id: 'user-owner' },
          }),
        }),
      } as unknown as ExecutionContext;

      await expect(guard.canActivate(mockContext)).rejects.toThrow(NotFoundException);
    });

    it('blocks cross-tenant access completely', async () => {
      docDb.set('doc-tenant-b', {
        id: 'doc-tenant-b',
        workspaceId: 'ws-tenant-b',
        isDeleted: false,
        isRestricted: false,
        treePath: '/doc-tenant-b/',
      });

      // User belongs only to ws-tenant-a
      memberDb.set('ws-tenant-a_user-1', {
        workspaceId: 'ws-tenant-a',
        userId: 'user-1',
        role: UserRole.OWNER,
      });

      const perm = await guard.resolveEffectivePermission('doc-tenant-b', { userId: 'user-1' });
      expect(perm).toBe(DocPermission.NONE);
    });
  });
});
