import { AuditAction, DocPermission } from '@syncnote/shared';
import { TrashService } from '../../src/modules/trash/trash.service';

function createInMemoryTrashHarness() {
  const docs = new Map<string, any>();
  const auditLogs: Array<{ id: string; workspaceId: string; docId: string; action: string; details: any; createdAt: Date }> = [];
  let seq = 1;

  const matchesWhere = (row: any, where: any): boolean => {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'id' && v && typeof v === 'object') {
        if ('not' in v && row.id === (v as any).not) return false;
        if ('in' in v && !((v as any).in as string[]).includes(row.id)) return false;
        if ('notIn' in v && ((v as any).notIn as string[]).includes(row.id)) return false;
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
    document: {
      findUnique: jest.fn(async ({ where }: any) => {
        const d = docs.get(where.id);
        return d ? { ...d } : null;
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        for (const d of docs.values()) {
          if (matchesWhere(d, where)) return { ...d };
        }
        return null;
      }),
      findMany: jest.fn(async ({ where }: any) =>
        Array.from(docs.values()).filter((d) => matchesWhere(d, where)).map((d) => ({ ...d })),
      ),
      update: jest.fn(async ({ where, data }: any) => {
        const existing = docs.get(where.id);
        const updated = { ...existing, ...data };
        docs.set(where.id, updated);
        return { ...updated };
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [id, d] of docs.entries()) {
          if (matchesWhere(d, where)) {
            docs.set(id, { ...d, ...data });
            count++;
          }
        }
        return { count };
      }),
    },
    auditLog: {
      findFirst: jest.fn(async ({ where }: any) => {
        const matched = auditLogs
          .filter((l) => matchesWhere(l, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return matched[0] ? { ...matched[0] } : null;
      }),
    },
  };

  const auditService: any = {
    recordLog: jest.fn(async (entry: any) => {
      auditLogs.push({
        id: `log-${seq}`,
        workspaceId: entry.workspaceId,
        docId: entry.docId,
        action: entry.action,
        details: entry.details,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, seq++)),
      });
    }),
  };

  const lexoRankService: any = {
    generateBetween: jest.fn(() => 'h00001'),
  };

  const permissionGuard: any = {
    resolveEffectivePermission: jest.fn(async () => DocPermission.OWNER),
    assertUnlocked: jest.fn(),
    findRestrictedInheritance: jest.fn(async () => null),
    applyRestrictedInheritance: jest.fn(),
  };

  const service = new TrashService(
    prisma,
    lexoRankService,
    permissionGuard,
    undefined,
    undefined,
    undefined,
    auditService,
  );

  return { docs, auditLogs, service, auditService };
}

describe('TrashService batch-scoped restoration', () => {
  it('restores A and C while keeping previously deleted child B in trash (in-place)', async () => {
    const { docs, service } = createInMemoryTrashHarness();
    const now = new Date();
    docs.set('doc-a', { id: 'doc-a', workspaceId: 'ws-1', parentId: null, treePath: '/doc-a/', rank: 'h00000', title: 'A', contentAst: {}, contentMd: '', currentVersion: 1, isRestricted: false, isLocked: false, isDeleted: false, createdBy: 'u1', createdAt: now, updatedAt: now });
    docs.set('doc-b', { id: 'doc-b', workspaceId: 'ws-1', parentId: 'doc-a', treePath: '/doc-a/doc-b/', rank: 'h00001', title: 'B', contentAst: {}, contentMd: '', currentVersion: 1, isRestricted: false, isLocked: false, isDeleted: false, createdBy: 'u1', createdAt: now, updatedAt: now });
    docs.set('doc-c', { id: 'doc-c', workspaceId: 'ws-1', parentId: 'doc-a', treePath: '/doc-a/doc-c/', rank: 'h00002', title: 'C', contentAst: {}, contentMd: '', currentVersion: 1, isRestricted: false, isLocked: false, isDeleted: false, createdBy: 'u1', createdAt: now, updatedAt: now });

    await service.softDelete('doc-b', 'u1');
    await service.softDelete('doc-a', 'u1');
    expect(docs.get('doc-a').isDeleted).toBe(true);
    expect(docs.get('doc-b').isDeleted).toBe(true);
    expect(docs.get('doc-c').isDeleted).toBe(true);

    await service.restoreDocument('doc-a', 'u1');

    expect(docs.get('doc-a').isDeleted).toBe(false);
    expect(docs.get('doc-c').isDeleted).toBe(false);
    expect(docs.get('doc-b').isDeleted).toBe(true);
  });

  it('restores only same-batch children during orphan rescue and re-roots remaining trashed child treePath', async () => {
    const { docs, service } = createInMemoryTrashHarness();
    const now = new Date();
    docs.set('doc-root', { id: 'doc-root', workspaceId: 'ws-1', parentId: null, treePath: '/doc-root/', rank: 'h00000', title: 'Root', contentAst: {}, contentMd: '', currentVersion: 1, isRestricted: false, isLocked: false, isDeleted: false, createdBy: 'u1', createdAt: now, updatedAt: now });
    docs.set('doc-a', { id: 'doc-a', workspaceId: 'ws-1', parentId: 'doc-root', treePath: '/doc-root/doc-a/', rank: 'h00001', title: 'A', contentAst: {}, contentMd: '', currentVersion: 1, isRestricted: false, isLocked: false, isDeleted: false, createdBy: 'u1', createdAt: now, updatedAt: now });
    docs.set('doc-b', { id: 'doc-b', workspaceId: 'ws-1', parentId: 'doc-a', treePath: '/doc-root/doc-a/doc-b/', rank: 'h00002', title: 'B', contentAst: {}, contentMd: '', currentVersion: 1, isRestricted: false, isLocked: false, isDeleted: false, createdBy: 'u1', createdAt: now, updatedAt: now });
    docs.set('doc-c', { id: 'doc-c', workspaceId: 'ws-1', parentId: 'doc-a', treePath: '/doc-root/doc-a/doc-c/', rank: 'h00003', title: 'C', contentAst: {}, contentMd: '', currentVersion: 1, isRestricted: false, isLocked: false, isDeleted: false, createdBy: 'u1', createdAt: now, updatedAt: now });

    await service.softDelete('doc-b', 'u1');
    await service.softDelete('doc-a', 'u1');
    docs.delete('doc-root'); // Simulate parent purged before restoring A

    await service.restoreDocument('doc-a', 'u1');

    expect(docs.get('doc-a').isDeleted).toBe(false);
    expect(docs.get('doc-a').parentId).toBeNull();
    expect(docs.get('doc-a').treePath).toBe('/doc-a/');
    expect(docs.get('doc-c').isDeleted).toBe(false);
    expect(docs.get('doc-c').treePath).toBe('/doc-a/doc-c/');
    expect(docs.get('doc-b').isDeleted).toBe(true);
    expect(docs.get('doc-b').treePath).toBe('/doc-a/doc-b/');
  });
});
