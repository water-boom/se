import { DocPermission, UserRole } from '@syncnote/shared';
import { DocumentService } from '../../src/modules/document/document.service';

function createDuplicateHarness() {
  const docs = new Map<string, any>();
  const versions: any[] = [];
  const acls: any[] = [];
  const tagRels: any[] = [];

  const matchesWhere = (row: any, where: any): boolean => {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'id' && v && typeof v === 'object') {
        if ('not' in v && row.id === (v as any).not) return false;
        if ('in' in v && !((v as any).in as string[]).includes(row.id)) return false;
        continue;
      }
      if (k === 'docId' && v && typeof v === 'object' && 'in' in v) {
        if (!((v as any).in as string[]).includes(row.docId)) return false;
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
      findUnique: jest.fn(async ({ where }: any) => ({ id: where.id, name: 'WS' })),
    },
    workspaceMember: {
      findUnique: jest.fn(async () => ({ workspaceId: 'ws-1', userId: 'u1', role: UserRole.EDITOR })),
    },
    document: {
      findUnique: jest.fn(async ({ where }: any) => (docs.has(where.id) ? { ...docs.get(where.id) } : null)),
      findFirst: jest.fn(async ({ where }: any) => {
        for (const d of docs.values()) if (matchesWhere(d, where)) return { ...d };
        return null;
      }),
      findMany: jest.fn(async ({ where }: any) =>
        Array.from(docs.values()).filter((d) => matchesWhere(d, where)).map((d) => ({ ...d })),
      ),
      create: jest.fn(async ({ data }: any) => {
        const now = new Date();
        const row = { ...data, createdAt: now, updatedAt: now };
        docs.set(row.id, row);
        return { ...row };
      }),
    },
    documentCollabState: { create: jest.fn(async ({ data }: any) => data) },
    documentVersion: { create: jest.fn(async ({ data }: any) => { versions.push(data); return data; }) },
    documentAcl: {
      findMany: jest.fn(async ({ where }: any) => acls.filter((a) => matchesWhere(a, where))),
      create: jest.fn(async ({ data }: any) => { acls.push(data); return data; }),
    },
    relDocumentTag: {
      findMany: jest.fn(async ({ where }: any) => tagRels.filter((r) => matchesWhere(r, where))),
      create: jest.fn(async ({ data }: any) => { tagRels.push(data); return data; }),
    },
  };

  const lexoRank: any = {
    generateBetween: jest.fn(() => 'h00099'),
    calculateMidRank: jest.fn(() => 'h00099'),
  };
  const guard: any = {
    resolveEffectivePermission: jest.fn(async (doc: any) => {
      if (doc.id === 'secret-child') return DocPermission.NONE;
      return DocPermission.EDIT;
    }),
  };

  const service = new DocumentService(prisma, lexoRank, guard);
  return { docs, versions, acls, tagRels, service };
}

describe('DocumentService.duplicate', () => {
  it('duplicates full visible subtree preserving cover, icon, tags, and pruning restricted branches', async () => {
    const { docs, versions, acls, tagRels, service } = createDuplicateHarness();
    const now = new Date();
    docs.set('root', {
      id: 'root', workspaceId: 'ws-1', parentId: null, treePath: '/root/', rank: 'h00001',
      title: '操作手册', icon: 'emblem:book', cover: 'cover:slate',
      contentAst: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '根正文' }] }] },
      contentMd: '根正文', currentVersion: 1, isRestricted: false, isLocked: false, isDeleted: false, createdBy: 'u1', createdAt: now, updatedAt: now,
    });
    docs.set('child-ok', {
      id: 'child-ok', workspaceId: 'ws-1', parentId: 'root', treePath: '/root/child-ok/', rank: 'h00002',
      title: '安装步骤', icon: 'emblem:gear', cover: 'cover:warm',
      contentAst: { type: 'doc', content: [] }, contentMd: '安装', currentVersion: 1, isRestricted: true, isLocked: false, isDeleted: false, createdBy: 'u1', createdAt: now, updatedAt: now,
    });
    docs.set('secret-child', {
      id: 'secret-child', workspaceId: 'ws-1', parentId: 'root', treePath: '/root/secret-child/', rank: 'h00003',
      title: '内部机密', icon: null, cover: null,
      contentAst: { type: 'doc', content: [] }, contentMd: 'secret', currentVersion: 1, isRestricted: true, isLocked: false, isDeleted: false, createdBy: 'u2', createdAt: now, updatedAt: now,
    });
    docs.set('under-secret', {
      id: 'under-secret', workspaceId: 'ws-1', parentId: 'secret-child', treePath: '/root/secret-child/under-secret/', rank: 'h00001',
      title: '机密子页', icon: null, cover: null,
      contentAst: { type: 'doc', content: [] }, contentMd: 'hidden', currentVersion: 1, isRestricted: false, isLocked: false, isDeleted: false, createdBy: 'u2', createdAt: now, updatedAt: now,
    });
    acls.push({ docId: 'child-ok', userId: 'u-teammate', permission: 'READ' });
    tagRels.push({ docId: 'root', tagId: 'tag-1' }, { docId: 'child-ok', tagId: 'tag-2' });

    const createdRoot = await service.duplicate('root', 'u1', { includeChildren: true });

    expect(createdRoot.title).toBe('操作手册 (副本)');
    expect(createdRoot.icon).toBe('emblem:book');
    expect(createdRoot.cover).toBe('cover:slate');
    expect(createdRoot.id).not.toBe('root');

    // Original 4 + copied 2 (root + child-ok); secret-child and under-secret MUST be pruned
    expect(docs.size).toBe(6);
    const copiedChild = Array.from(docs.values()).find((d) => d.parentId === createdRoot.id);
    expect(copiedChild).toBeDefined();
    expect(copiedChild.title).toBe('安装步骤');
    expect(copiedChild.cover).toBe('cover:warm');
    expect(copiedChild.treePath).toBe(`/${createdRoot.id}/${copiedChild.id}/`);
    expect(copiedChild.isRestricted).toBe(true);

    // Restricted child ACLs preserved including original teammate + caller
    expect(acls.filter((a) => a.docId === copiedChild.id).map((a) => a.userId).sort()).toEqual(['u-teammate', 'u1']);
    // Tags preserved on both root and child
    expect(tagRels.filter((r) => r.docId === createdRoot.id).map((r) => r.tagId)).toEqual(['tag-1']);
    expect(tagRels.filter((r) => r.docId === copiedChild.id).map((r) => r.tagId)).toEqual(['tag-2']);
    // V1 snapshots created for each copied doc
    expect(versions).toHaveLength(2);
  });
});
