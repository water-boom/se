import { describe, it, expect, vi } from 'vitest';
import { DocPermission } from '@syncnote/shared';
import { checkDocAccess, setCustomSessionChecker, setPrismaClient } from '../src/auth.js';
import { validateActiveShareConnections } from '../src/index.js';

describe('Live share access checks', () => {
  it('denies a token after its share is revoked, expired or changed', async () => {
    let share: any = { docId: 'doc-1', permission: 'READ', allowExport: false,
      expiresAt: null, document: { isDeleted: false } };
    setPrismaClient({ documentShare: { findUnique: async () => share } });
    const payload = { docId: 'doc-1', shareToken: 'token-1', permission: 'READ', allowExport: false,
      exp: Math.floor(Date.now() / 1000) + 60 };
    expect(await checkDocAccess('doc-1', undefined, payload)).toBe(DocPermission.READ);
    share.expiresAt = new Date(Date.now() - 1000);
    expect(await checkDocAccess('doc-1', undefined, payload)).toBe(DocPermission.NONE);
    share.expiresAt = null;
    share.allowExport = true;
    expect(await checkDocAccess('doc-1', undefined, payload)).toBe(DocPermission.NONE);
    share = null;
    expect(await checkDocAccess('doc-1', undefined, payload)).toBe(DocPermission.NONE);
  });

  it('allows non-restricted descendants for includeChildren=true and blocks restricted/deleted/outside docs', async () => {
    const docs = new Map<string, any>([
      ['root', { id: 'root', workspaceId: 'ws-1', parentId: null, treePath: '/root/', isDeleted: false, isRestricted: false }],
      ['child', { id: 'child', workspaceId: 'ws-1', parentId: 'root', treePath: '/root/child/', isDeleted: false, isRestricted: false }],
      ['secret', { id: 'secret', workspaceId: 'ws-1', parentId: 'root', treePath: '/root/secret/', isDeleted: false, isRestricted: true }],
      ['secret-child', { id: 'secret-child', workspaceId: 'ws-1', parentId: 'secret', treePath: '/root/secret/secret-child/', isDeleted: false, isRestricted: false }],
      ['deleted-parent', { id: 'deleted-parent', workspaceId: 'ws-1', parentId: 'root', treePath: '/root/deleted-parent/', isDeleted: true, isRestricted: false }],
      ['orphan-child', { id: 'orphan-child', workspaceId: 'ws-1', parentId: 'deleted-parent', treePath: '/root/deleted-parent/orphan-child/', isDeleted: false, isRestricted: false }],
      ['outside', { id: 'outside', workspaceId: 'ws-1', parentId: null, treePath: '/outside/', isDeleted: false, isRestricted: false }],
    ]);
    setPrismaClient({
      documentShare: {
        findUnique: async () => ({
          docId: 'root',
          shareToken: 'tk_dir',
          permission: 'READ',
          allowExport: true,
          includeChildren: true,
          expiresAt: null,
          document: docs.get('root'),
        }),
      },
      document: {
        findUnique: async ({ where }: any) => docs.get(where.id) || null,
        findMany: async ({ where }: any) => {
          const ids = where.id?.in || [];
          return ids.map((id: string) => docs.get(id)).filter(Boolean);
        },
      },
    });

    const dirPayload = {
      docId: 'root',
      rootDocId: 'root',
      includeChildren: true,
      workspaceId: 'ws-1',
      shareToken: 'tk_dir',
      permission: 'READ',
      allowExport: true,
      exp: Math.floor(Date.now() / 1000) + 60,
    };

    expect(await checkDocAccess('child', undefined, dirPayload)).toBe(DocPermission.READ);
    expect(await checkDocAccess('secret', undefined, dirPayload)).toBe(DocPermission.NONE);
    expect(await checkDocAccess('secret-child', undefined, dirPayload)).toBe(DocPermission.NONE);
    expect(await checkDocAccess('orphan-child', undefined, dirPayload)).toBe(DocPermission.NONE);
    expect(await checkDocAccess('outside', undefined, dirPayload)).toBe(DocPermission.NONE);
  });

  it('closes a revoked share connection and leaves member connections untouched', async () => {
    setPrismaClient({ documentShare: { findUnique: async () => null } });
    const shared = { context: { sharePayload: { docId: 'doc-1', shareToken: 'token', permission: 'READ', allowExport: false } }, close: vi.fn() };
    const member = { context: {}, close: vi.fn() };
    const instance = { documents: new Map([['doc-1', { getConnections: () => [shared, member] }]]) };
    await validateActiveShareConnections(instance as any);
    expect(shared.close).toHaveBeenCalledOnce();
    expect(member.close).not.toHaveBeenCalled();
  });

  it('closes an active member connection after its session is revoked', async () => {
    setCustomSessionChecker(async () => false);
    try {
      const member = { context: { sessionPayload: { sub: 'user-1', sid: 'session-1' } }, close: vi.fn() };
      const instance = { documents: new Map([['doc-1', { getConnections: () => [member] }]]) };
      await validateActiveShareConnections(instance as any);
      expect(member.close).toHaveBeenCalledOnce();
    } finally { setCustomSessionChecker(null); }
  });
});
