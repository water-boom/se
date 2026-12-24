import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@syncnote/shared';
import { TrashService } from '../../src/modules/trash/trash.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';

function createTrashSecurityHarness() {
  const docs = new Map<string, any>();
  const acls: Array<{ docId: string; userId: string; permission: string }> = [];
  const shares: Array<{ id: string; docId: string }> = [];
  const members = new Map<string, any>([
    ['ws-1_owner', { workspaceId: 'ws-1', userId: 'owner', role: UserRole.OWNER }],
    ['ws-1_admin', { workspaceId: 'ws-1', userId: 'admin', role: UserRole.ADMIN }],
    ['ws-1_editor', { workspaceId: 'ws-1', userId: 'editor', role: UserRole.EDITOR }],
  ]);

  const matches = (row: any, where: any): boolean => {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'id' && v && typeof v === 'object') {
        if ('in' in v && !((v as any).in as string[]).includes(row.id)) return false;
        if ('not' in v && row.id === (v as any).not) return false;
        continue;
      }
      if (k === 'treePath' && v && typeof v === 'object' && 'startsWith' in v) {
        if (!String(row.treePath || '').startsWith(String((v as any).startsWith))) return false;
        continue;
      }
      if (row[k] !== v) return false;
    }
    return true;
  };

  const prisma: any = {
    $transaction: async (fn: any) => fn(prisma),
    workspace: {
      findUnique: jest.fn(async ({ where }: any) => (where.id === 'ws-1' ? { id: 'ws-1' } : null)),
    },
    workspaceMember: {
      findUnique: jest.fn(async ({ where }: any) =>
        members.get(`${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`) || null,
      ),
    },
    document: {
      findUnique: jest.fn(async ({ where }: any) => {
        const d = docs.get(where.id);
        return d ? { ...d } : null;
      }),
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async ({ where }: any) =>
        [...docs.values()].filter((d) => matches(d, where)).map((d) => ({ ...d })),
      ),
      update: jest.fn(async ({ where, data }: any) => {
        const cur = docs.get(where.id);
        const next = { ...cur, ...data };
        docs.set(where.id, next);
        return { ...next };
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        let count = 0;
        for (const [id, d] of [...docs.entries()]) {
          if (matches(d, where)) {
            docs.delete(id);
            count++;
          }
        }
        return { count };
      }),
    },
    documentAcl: {
      findMany: jest.fn(async ({ where }: any) =>
        acls.filter((a) => {
          if (where.docId?.in && !where.docId.in.includes(a.docId)) return false;
          if (typeof where.docId === 'string' && a.docId !== where.docId) return false;
          if (where.userId && a.userId !== where.userId) return false;
          return true;
        }),
      ),
      deleteMany: jest.fn(async ({ where }: any) => {
        for (let i = acls.length - 1; i >= 0; i--) {
          if (acls[i].docId === where.docId) acls.splice(i, 1);
        }
        return { count: 1 };
      }),
      createMany: jest.fn(async ({ data }: any) => {
        acls.push(...data);
        return { count: data.length };
      }),
    },
    documentShare: {
      deleteMany: jest.fn(async ({ where }: any) => {
        const ids = new Set(where.docId?.in || []);
        for (let i = shares.length - 1; i >= 0; i--) {
          if (ids.has(shares[i].docId)) shares.splice(i, 1);
        }
        return { count: 1 };
      }),
    },
  };

  const guard = new DocumentPermissionGuard(prisma);
  const service = new TrashService(prisma, { generateBetween: () => 'n00000' } as any, guard);
  return { docs, acls, shares, service };
}

describe('TrashService security invariants', () => {
  it('emptyTrash preserves restricted and locked trashed docs AND their ancestors for excluded ADMIN', async () => {
    const { docs, service } = createTrashSecurityHarness();
    docs.set('doc-normal', { id: 'doc-normal', workspaceId: 'ws-1', parentId: null, treePath: '/doc-normal/', isRestricted: false, isLocked: false, isDeleted: true, createdBy: 'owner' });
    docs.set('doc-parent', { id: 'doc-parent', workspaceId: 'ws-1', parentId: null, treePath: '/doc-parent/', isRestricted: false, isLocked: false, isDeleted: true, createdBy: 'owner' });
    docs.set('doc-child-locked', { id: 'doc-child-locked', workspaceId: 'ws-1', parentId: 'doc-parent', treePath: '/doc-parent/doc-child-locked/', isRestricted: false, isLocked: true, isDeleted: true, createdBy: 'owner' });
    docs.set('doc-locked', { id: 'doc-locked', workspaceId: 'ws-1', parentId: null, treePath: '/doc-locked/', isRestricted: false, isLocked: true, isDeleted: true, createdBy: 'owner' });
    docs.set('doc-secret', { id: 'doc-secret', workspaceId: 'ws-1', parentId: null, treePath: '/doc-secret/', isRestricted: true, isLocked: false, isDeleted: true, createdBy: 'owner' });

    const res = await service.emptyTrash('ws-1', 'admin');
    expect(res).toEqual({ success: true, count: 1 });
    expect(docs.has('doc-normal')).toBe(false);
    expect(docs.has('doc-parent')).toBe(true);
    expect(docs.has('doc-child-locked')).toBe(true);
    expect(docs.has('doc-locked')).toBe(true);
    expect(docs.has('doc-secret')).toBe(true);
  });

  it('orphan restore replaces stale child ACLs, deletes shares, and blocks non-boundary managers', async () => {
    const { docs, acls, shares, service } = createTrashSecurityHarness();
    docs.set('boundary', { id: 'boundary', workspaceId: 'ws-1', parentId: null, treePath: '/boundary/', isRestricted: true, isLocked: false, isDeleted: true, createdBy: 'owner' });
    docs.set('child', { id: 'child', workspaceId: 'ws-1', parentId: 'boundary', treePath: '/boundary/child/', isRestricted: false, isLocked: false, isDeleted: true, createdBy: 'editor', title: 'Child' });
    acls.push({ docId: 'boundary', userId: 'editor', permission: 'EDIT' });
    acls.push({ docId: 'child', userId: 'outsider-stale', permission: 'EDIT' });
    shares.push({ id: 'share-1', docId: 'child' });

    await expect(service.restoreDocument('child', 'editor')).rejects.toThrow(ForbiddenException);

    const restored = await service.restoreDocument('child', 'owner');
    expect(restored.parentId).toBeNull();
    expect(restored.isRestricted).toBe(true);
    expect(acls.some((a) => a.docId === 'child' && a.userId === 'outsider-stale')).toBe(false);
    expect(acls.some((a) => a.docId === 'child' && a.userId === 'owner')).toBe(true);
    expect(shares).toHaveLength(0);
  });
});
