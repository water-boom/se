import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { PrismaService } from '../../src/prisma/prisma.service';
import { LexoRankService } from '../../src/modules/tree/lexorank.service';
import { DocPermission, UserRole } from '@syncnote/shared';

describe('Deep & Robustness Test Suite: Server Security, ACL & Monotonic LexoRank', () => {
  describe('1. LexoRank Boundary Stress & Monotonic Invariant', () => {
    let lexo: LexoRankService;

    beforeEach(() => {
      lexo = new LexoRankService();
    });

    it('guarantees strict monotonic ordering over 100 consecutive head insertions', () => {
      let currentHead = 'h00000';
      const ranks: string[] = [currentHead];

      for (let i = 0; i < 100; i++) {
        const newHead = lexo.generateBetween(null, currentHead);
        expect(newHead < currentHead).toBe(true);
        expect(newHead).not.toContain(':');
        ranks.unshift(newHead);
        currentHead = newHead;
      }

      // Check strictly ascending sorted array matches original sequence
      const sortedRanks = [...ranks].sort();
      expect(ranks).toEqual(sortedRanks);
    });

    it('guarantees strict monotonic ordering over 100 consecutive tail insertions', () => {
      let currentTail = 'h00000';
      const ranks: string[] = [currentTail];

      for (let i = 0; i < 100; i++) {
        const newTail = lexo.generateBetween(currentTail, null);
        expect(newTail > currentTail).toBe(true);
        expect(newTail).not.toContain(':');
        ranks.push(newTail);
        currentTail = newTail;
      }

      const sortedRanks = [...ranks].sort();
      expect(ranks).toEqual(sortedRanks);
    });

    it('guarantees no collision over 50 recursive micro-gap bisections', () => {
      let left = '0';
      let right = '1';
      const bisections: string[] = [];

      for (let i = 0; i < 50; i++) {
        const mid = lexo.generateBetween(left, right);
        expect(left < mid).toBe(true);
        expect(mid < right).toBe(true);
        bisections.push(mid);
        // Shrink interval to [mid, right]
        left = mid;
      }

      // Every generated rank must be unique
      const uniqueSet = new Set(bisections);
      expect(uniqueSet.size).toBe(50);
    });
  });

  describe('2. DocumentPermissionGuard Deep ACL & Share Token Gatekeeping', () => {
    let guard: DocumentPermissionGuard;
    let mockPrisma: any;

    const docStore = new Map<string, any>();
    const memberStore = new Map<string, any>();
    const aclStore = new Map<string, any>();

    beforeEach(async () => {
      docStore.clear();
      memberStore.clear();
      aclStore.clear();

      mockPrisma = {
        document: {
          findUnique: jest.fn(async ({ where }: any) => {
            return docStore.get(where.id) || null;
          }),
          findMany: jest.fn(async ({ where }: any) => {
            const list: any[] = [];
            const ids = where.id?.in || [];
            for (const id of ids) {
              const d = docStore.get(id);
              if (d && (!where.isRestricted || d.isRestricted)) {
                list.push(d);
              }
            }
            return list;
          }),
        },
        workspaceMember: {
          findUnique: jest.fn(async ({ where }: any) => {
            const key = `${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`;
            return memberStore.get(key) || null;
          }),
        },
        documentAcl: {
          findUnique: jest.fn(async ({ where }: any) => {
            const key = `${where.docId_userId.docId}_${where.docId_userId.userId}`;
            return aclStore.get(key) || null;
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

    const createMockContext = (
      params: Record<string, string>,
      user: any = null,
      sharePayload: any = null,
    ): { ctx: ExecutionContext; req: any } => {
      const req: any = {
        params,
        user,
        sharePayload,
      };
      const ctx = {
        switchToHttp: () => ({
          getRequest: () => req,
          getResponse: () => ({}),
        }),
        getHandler: () => ({}),
        getClass: () => ({}),
      } as any;
      return { ctx, req };
    };

    it('rejects access to deleted/trashed documents with 404 NotFoundException', async () => {
      docStore.set('doc-trashed', {
        id: 'doc-trashed',
        workspaceId: 'ws-1',
        isDeleted: true,
        isRestricted: false,
      });

      const { ctx } = createMockContext(
        { id: 'doc-trashed' },
        { id: 'user-1' },
      );

      await expect(guard.canActivate(ctx)).rejects.toThrow(NotFoundException);
    });

    it('permits valid public share link access for non-restricted doc while blocking restricted docs', async () => {
      docStore.set('doc-public-shared', {
        id: 'doc-public-shared',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: false,
        treePath: '/doc-public-shared/',
      });
      docStore.set('doc-restricted-shared', {
        id: 'doc-restricted-shared',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: true,
        treePath: '/doc-restricted-shared/',
      });

      // 1. Anonymous visitor with share payload on non-restricted doc
      const { ctx: anonCtx, req: anonReq } = createMockContext(
        { id: 'doc-public-shared' },
        null,
        { docId: 'doc-public-shared', permission: 'READ' },
      );
      const anonAllowed = await guard.canActivate(anonCtx);
      expect(anonAllowed).toBe(true);
      expect(anonReq.effectivePermission).toBe(DocPermission.READ);

      // 2. Logged-in user from outside workspace with COMMENT share payload on non-restricted doc
      const { ctx: userCtx, req: userReq } = createMockContext(
        { id: 'doc-public-shared' },
        { id: 'user-outsider' },
        { docId: 'doc-public-shared', permission: 'COMMENT' },
      );
      const userAllowed = await guard.canActivate(userCtx);
      expect(userAllowed).toBe(true);
      expect(userReq.effectivePermission).toBe(DocPermission.READ);

      // 3. Share link MUST be rejected with 404 when document is restricted
      const { ctx: restrictedShareCtx } = createMockContext(
        { id: 'doc-restricted-shared' },
        null,
        { docId: 'doc-restricted-shared', permission: 'READ' },
      );
      await expect(guard.canActivate(restrictedShareCtx)).rejects.toThrow(NotFoundException);
    });

    it('applies Safe 404 Obfuscation when anonymous or unauthorized user accesses restricted document without share token', async () => {
      docStore.set('doc-restricted', {
        id: 'doc-restricted',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: true,
        treePath: '/doc-restricted/',
      });

      // Anonymous access without share token
      const { ctx: anonCtx } = createMockContext(
        { id: 'doc-restricted' },
        null,
      );

      await expect(guard.canActivate(anonCtx)).rejects.toThrow(
        new NotFoundException('文档记录不存在或已被删除'),
      );
    });

    it('inherits ACL from nearest restricted ancestor in tree hierarchy', async () => {
      // Root folder: Restricted
      docStore.set('folder-restricted', {
        id: 'folder-restricted',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: true,
        treePath: '/folder-restricted/',
      });

      // Sub-document: Not directly marked restricted, but inherits from parent
      docStore.set('doc-sub', {
        id: 'doc-sub',
        workspaceId: 'ws-1',
        isDeleted: false,
        isRestricted: false,
        treePath: '/folder-restricted/doc-sub/',
      });

      // User has EDIT in folder ACL
      aclStore.set('folder-restricted_user-alice', {
        docId: 'folder-restricted',
        userId: 'user-alice',
        permission: DocPermission.EDIT,
      });

      // User is workspace VIEWER
      memberStore.set('ws-1_user-alice', {
        workspaceId: 'ws-1',
        userId: 'user-alice',
        role: UserRole.VIEWER,
      });

      const { ctx, req } = createMockContext(
        { id: 'doc-sub' },
        { id: 'user-alice' },
      );

      const allowed = await guard.canActivate(ctx);
      expect(allowed).toBe(true);
      expect(req.effectivePermission).toBe(DocPermission.EDIT);
    });
  });
});
