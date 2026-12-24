import { DocPermission, UserRole } from '@syncnote/shared';
import { DocumentService } from '../../src/modules/document/document.service';
import { TagService } from '../../src/modules/tag/tag.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';

describe('Document move/ACL & Tag rename security invariants', () => {
  it('clears dormant share links when moving an unrestricted doc into a restricted subtree', async () => {
    const docs = new Map<string, any>([
      ['secret-parent', { id: 'secret-parent', workspaceId: 'ws-1', parentId: null, treePath: '/secret-parent/', rank: 'h00000', isRestricted: true, isLocked: false, isDeleted: false, createdBy: 'owner' }],
      ['public-doc', { id: 'public-doc', workspaceId: 'ws-1', parentId: null, treePath: '/public-doc/', rank: 'i00000', isRestricted: false, isLocked: false, isDeleted: false, createdBy: 'owner' }],
    ]);
    const shares = [{ id: 's1', docId: 'public-doc' }];
    const deletedShareDocIds: string[] = [];

    const prisma: any = {
      $transaction: async (fn: any) => fn(prisma),
      workspaceMember: {
        findUnique: jest.fn(async () => ({ workspaceId: 'ws-1', userId: 'owner', role: UserRole.OWNER })),
      },
      document: {
        findUnique: jest.fn(async ({ where }: any) => {
          const d = docs.get(where.id);
          return d ? { ...d } : null;
        }),
        findFirst: jest.fn(async () => null),
        findMany: jest.fn(async ({ where }: any) => {
          if (where.id?.in) return [...docs.values()].filter((d) => where.id.in.includes(d.id) && (!where.isRestricted || d.isRestricted));
          if (where.treePath?.startsWith) return [...docs.values()].filter((d) => d.treePath.startsWith(where.treePath.startsWith));
          return [];
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const cur = docs.get(where.id);
          const next = { ...cur, ...data };
          docs.set(where.id, next);
          return { ...next };
        }),
      },
      documentAcl: { findMany: jest.fn(async () => []) },
      documentShare: {
        deleteMany: jest.fn(async ({ where }: any) => {
          for (const id of where.docId?.in || []) {
            deletedShareDocIds.push(id);
            for (let i = shares.length - 1; i >= 0; i--) {
              if (shares[i].docId === id) shares.splice(i, 1);
            }
          }
          return { count: 1 };
        }),
      },
    };
    const lexoRank: any = {
      validateCycle: jest.fn(),
      generateBetween: jest.fn(() => 'n00000'),
    };
    const guard = new DocumentPermissionGuard(prisma);
    const service = new DocumentService(prisma, lexoRank, guard);

    await service.move('public-doc', 'owner', { targetParentId: 'secret-parent' });
    expect(deletedShareDocIds).toContain('public-doc');
    expect(shares).toHaveLength(0);
  });

  it('auto-includes workspace ADMIN when restricting a document without self in whitelist', async () => {
    const doc = {
      id: 'doc-1',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-1/',
      isRestricted: false,
      isLocked: false,
      isDeleted: false,
      createdBy: 'owner',
    };
    const acls: Array<{ docId: string; userId: string; permission: string }> = [];
    const members = new Map<string, any>([
      ['ws-1_admin', { workspaceId: 'ws-1', userId: 'admin', role: UserRole.ADMIN, user: { id: 'admin', username: 'Admin', email: 'a@test.com', avatarUrl: null } }],
      ['ws-1_editor', { workspaceId: 'ws-1', userId: 'editor', role: UserRole.EDITOR, user: { id: 'editor', username: 'Editor', email: 'e@test.com', avatarUrl: null } }],
    ]);
    const prisma: any = {
      $transaction: async (fn: any) => fn(prisma),
      workspaceMember: {
        findUnique: jest.fn(async ({ where }: any) =>
          members.get(`${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`) || null,
        ),
        findMany: jest.fn(async () => [...members.values()]),
      },
      document: {
        findUnique: jest.fn(async () => ({ ...doc })),
        findMany: jest.fn(async ({ where }: any) => (where.isRestricted ? (doc.isRestricted ? [{ ...doc }] : []) : [{ ...doc }])),
        update: jest.fn(async ({ data }: any) => Object.assign(doc, data)),
      },
      documentAcl: {
        findMany: jest.fn(async ({ where }: any) =>
          acls.filter((a) => (!where.userId || a.userId === where.userId)).map((a) => ({
            ...a,
            user: members.get(`ws-1_${a.userId}`)?.user || { id: a.userId, username: a.userId, email: `${a.userId}@t.com`, avatarUrl: null },
          })),
        ),
        deleteMany: jest.fn(async () => { acls.length = 0; return { count: 0 }; }),
        createMany: jest.fn(async ({ data }: any) => { acls.push(...data); return { count: data.length }; }),
      },
    };
    const guard = new DocumentPermissionGuard(prisma);
    const service = new DocumentService(prisma, {} as any, guard);

    const result = await service.setAcls('doc-1', 'admin', {
      isRestricted: true,
      whitelist: [{ userId: 'editor', permission: 'READ' }],
    });
    expect(result.isRestricted).toBe(true);
    expect(acls.some((a) => a.userId === 'admin' && a.permission === 'EDIT')).toBe(true);
    expect(await guard.resolveEffectivePermission('doc-1', { userId: 'admin' })).toBe(DocPermission.EDIT);
  });

  it('re-syncs search index when renaming a tag', async () => {
    const syncDocuments = jest.fn(async () => {});
    const prisma: any = {
      tag: {
        findUnique: jest.fn(async ({ where }: any) =>
          where.id ? { id: 'tag-1', workspaceId: 'ws-1', name: 'Old', color: '#108ee9', createdAt: new Date() } : null,
        ),
        update: jest.fn(async ({ data }: any) => ({
          id: 'tag-1',
          workspaceId: 'ws-1',
          name: data.name,
          color: data.color,
          createdAt: new Date(),
        })),
      },
      workspaceMember: {
        findUnique: jest.fn(async () => ({ workspaceId: 'ws-1', userId: 'u1', role: UserRole.EDITOR })),
      },
      relDocumentTag: {
        findMany: jest.fn(async () => [{ docId: 'doc-1' }, { docId: 'doc-2' }]),
      },
    };
    const service = new TagService(prisma, {} as any, { syncDocuments } as any);
    await service.updateTag('tag-1', 'u1', { name: 'NewName' });
    expect(syncDocuments).toHaveBeenCalledWith(['doc-1', 'doc-2']);
  });
});
