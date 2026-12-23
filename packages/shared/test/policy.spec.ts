import { describe, it, expect } from 'vitest';
import {
  DocPermission,
  SharePermission,
  UserRole,
  canManageDocumentAcls,
  canResolveComment,
  canViewHistoryOrAudit,
  resolveDocumentAccess,
  resolveRedisConnectionUrl,
  resolveSearchVisibility,
} from '../src/index.js';

describe('Shared Domain Access Policy Engine', () => {
  it('blocks public share links on restricted documents or restricted ancestors', () => {
    const restrictedSelf = resolveDocumentAccess({
      doc: {
        id: 'doc-1',
        workspaceId: 'ws-1',
        treePath: '/doc-1/',
        isRestricted: true,
        isDeleted: false,
      },
      share: {
        docId: 'doc-1',
        permission: SharePermission.READ,
      },
    });
    expect(restrictedSelf.permission).toBe(DocPermission.NONE);

    const restrictedAncestor = resolveDocumentAccess({
      doc: {
        id: 'doc-child',
        workspaceId: 'ws-1',
        treePath: '/folder-secret/doc-child/',
        isRestricted: false,
        isDeleted: false,
      },
      ancestors: [
        {
          id: 'folder-secret',
          workspaceId: 'ws-1',
          isRestricted: true,
          createdBy: 'user-alice',
        },
      ],
      share: {
        docId: 'doc-child',
        permission: SharePermission.COMMENT,
      },
    });
    expect(restrictedAncestor.permission).toBe(DocPermission.NONE);
  });

  it('grants controlled READ permission to valid share links on non-restricted docs', () => {
    const res = resolveDocumentAccess({
      doc: {
        id: 'doc-open',
        workspaceId: 'ws-1',
        treePath: '/doc-open/',
        isRestricted: false,
        isDeleted: false,
      },
      share: {
        docId: 'doc-open',
        permission: SharePermission.COMMENT,
        allowExport: false,
      },
    });
    expect(res.permission).toBe(DocPermission.READ);
    expect(res.isShareAccess).toBe(true);
    expect(res.sharePermission).toBe(SharePermission.COMMENT);
    expect(res.allowExport).toBe(false);
  });

  it('enforces single-page vs directory share scope and workspace boundaries', () => {
    const rootDoc = {
      id: 'root-1',
      workspaceId: 'ws-1',
      treePath: '/parent-0/root-1/',
      isRestricted: false,
      isDeleted: false,
    };
    const childDoc = {
      id: 'child-1',
      workspaceId: 'ws-1',
      treePath: '/parent-0/root-1/child-1/',
      isRestricted: false,
      isDeleted: false,
    };
    const grandchildDoc = {
      id: 'grand-1',
      workspaceId: 'ws-1',
      treePath: '/parent-0/root-1/child-1/grand-1/',
      isRestricted: false,
      isDeleted: false,
    };

    // Single-page share (includeChildren undefined / false) allows root, rejects child
    expect(
      resolveDocumentAccess({
        doc: rootDoc,
        share: { docId: 'root-1', permission: SharePermission.READ },
      }).permission,
    ).toBe(DocPermission.READ);
    expect(
      resolveDocumentAccess({
        doc: childDoc,
        ancestors: [rootDoc],
        share: {
          docId: 'root-1',
          includeChildren: false,
          permission: SharePermission.READ,
        },
      }).permission,
    ).toBe(DocPermission.NONE);

    // Directory share (includeChildren: true) allows root, direct child, and deeply nested grandchild
    for (const [doc, ancestors] of [
      [rootDoc, []],
      [childDoc, [rootDoc]],
      [grandchildDoc, [rootDoc, childDoc]],
    ] as const) {
      const access = resolveDocumentAccess({
        doc,
        ancestors: [...ancestors],
        share: {
          docId: 'root-1',
          rootDocId: 'root-1',
          workspaceId: 'ws-1',
          includeChildren: true,
          permission: SharePermission.COMMENT,
          allowExport: false,
        },
      });
      expect(access.permission).toBe(DocPermission.READ);
      expect(access.isShareAccess).toBe(true);
      expect(access.sharePermission).toBe(SharePermission.COMMENT);
      expect(access.allowExport).toBe(false);
    }

    // Blocks sibling, parent, and other workspace documents
    expect(
      resolveDocumentAccess({
        doc: {
          id: 'sibling-1',
          workspaceId: 'ws-1',
          treePath: '/parent-0/sibling-1/',
          isRestricted: false,
          isDeleted: false,
        },
        share: {
          docId: 'root-1',
          rootDocId: 'root-1',
          workspaceId: 'ws-1',
          includeChildren: true,
          permission: SharePermission.READ,
        },
      }).permission,
    ).toBe(DocPermission.NONE);
    expect(
      resolveDocumentAccess({
        doc: {
          id: 'parent-0',
          workspaceId: 'ws-1',
          treePath: '/parent-0/',
          isRestricted: false,
          isDeleted: false,
        },
        share: {
          docId: 'root-1',
          rootDocId: 'root-1',
          workspaceId: 'ws-1',
          includeChildren: true,
          permission: SharePermission.READ,
        },
      }).permission,
    ).toBe(DocPermission.NONE);
    expect(
      resolveDocumentAccess({
        doc: {
          id: 'child-1',
          workspaceId: 'ws-2',
          treePath: '/root-1/child-1/',
          isRestricted: false,
          isDeleted: false,
        },
        share: {
          docId: 'root-1',
          rootDocId: 'root-1',
          workspaceId: 'ws-1',
          includeChildren: true,
          permission: SharePermission.READ,
        },
      }).permission,
    ).toBe(DocPermission.NONE);
  });

  it('blocks directory share on restricted or deleted descendants and honors expiration', () => {
    const rootDoc = {
      id: 'root-1',
      workspaceId: 'ws-1',
      treePath: '/root-1/',
      isRestricted: false,
      isDeleted: false,
    };

    // Restricted direct child blocked
    expect(
      resolveDocumentAccess({
        doc: {
          id: 'secret-child',
          workspaceId: 'ws-1',
          treePath: '/root-1/secret-child/',
          isRestricted: true,
          isDeleted: false,
        },
        ancestors: [rootDoc],
        share: {
          docId: 'root-1',
          includeChildren: true,
          permission: SharePermission.READ,
        },
      }).permission,
    ).toBe(DocPermission.NONE);

    // Descendant of restricted intermediate node blocked
    expect(
      resolveDocumentAccess({
        doc: {
          id: 'grand-under-secret',
          workspaceId: 'ws-1',
          treePath: '/root-1/secret-child/grand-under-secret/',
          isRestricted: false,
          isDeleted: false,
        },
        ancestors: [
          rootDoc,
          {
            id: 'secret-child',
            workspaceId: 'ws-1',
            isRestricted: true,
            isDeleted: false,
          },
        ],
        share: {
          docId: 'root-1',
          includeChildren: true,
          permission: SharePermission.READ,
        },
      }).permission,
    ).toBe(DocPermission.NONE);

    // Deleted child blocked
    expect(
      resolveDocumentAccess({
        doc: {
          id: 'deleted-child',
          workspaceId: 'ws-1',
          treePath: '/root-1/deleted-child/',
          isRestricted: false,
          isDeleted: true,
        },
        ancestors: [rootDoc],
        share: {
          docId: 'root-1',
          includeChildren: true,
          permission: SharePermission.READ,
        },
      }).permission,
    ).toBe(DocPermission.NONE);

    // Child whose ancestor is deleted blocked
    expect(
      resolveDocumentAccess({
        doc: {
          id: 'grand-under-deleted',
          workspaceId: 'ws-1',
          treePath: '/root-1/deleted-child/grand-under-deleted/',
          isRestricted: false,
          isDeleted: false,
        },
        ancestors: [
          rootDoc,
          {
            id: 'deleted-child',
            workspaceId: 'ws-1',
            isRestricted: false,
            isDeleted: true,
          },
        ],
        share: {
          docId: 'root-1',
          includeChildren: true,
          permission: SharePermission.READ,
        },
      }).permission,
    ).toBe(DocPermission.NONE);

    // Expiration enforced on directory share
    expect(
      resolveDocumentAccess({
        doc: {
          id: 'child-1',
          workspaceId: 'ws-1',
          treePath: '/root-1/child-1/',
          isRestricted: false,
          isDeleted: false,
        },
        ancestors: [rootDoc],
        share: {
          docId: 'root-1',
          includeChildren: true,
          permission: SharePermission.READ,
          expiresAt: '2026-01-01T00:00:00.000Z',
        },
        options: { nowMs: new Date('2026-01-02T00:00:00.000Z').getTime() },
      }).permission,
    ).toBe(DocPermission.NONE);

    expect(
      resolveDocumentAccess({
        doc: {
          id: 'child-1',
          workspaceId: 'ws-1',
          treePath: '/root-1/child-1/',
          isRestricted: false,
          isDeleted: false,
        },
        ancestors: [rootDoc],
        share: {
          docId: 'root-1',
          includeChildren: true,
          permission: SharePermission.READ,
          exp: 1000,
        },
        options: { nowMs: 1000 * 1000 },
      }).permission,
    ).toBe(DocPermission.NONE);
  });

  it('enforces restricted boundary, supports includeDeleted for trash restore, and permits child ACL override within folder', () => {
    const ancestors = [
      { id: 'folder', workspaceId: 'ws-1', isRestricted: true, createdBy: 'user-owner' },
    ];
    const doc = {
      id: 'sub',
      workspaceId: 'ws-1',
      treePath: '/folder/sub/',
      isRestricted: false,
      isDeleted: true,
      createdBy: 'user-alice',
    };

    // Normal access rejects deleted doc
    expect(
      resolveDocumentAccess({
        doc,
        ancestors,
        workspaceMember: { role: UserRole.EDITOR },
        aclEntries: [{ docId: 'folder', userId: 'user-alice', permission: 'EDIT' }],
        userId: 'user-alice',
      }).permission,
    ).toBe(DocPermission.NONE);

    // Trash restore with includeDeleted=true resolves permission including explicit child override
    const restoreAllowed = resolveDocumentAccess({
      doc,
      ancestors,
      workspaceMember: { role: UserRole.EDITOR },
      aclEntries: [
        { docId: 'folder', userId: 'user-alice', permission: 'EDIT' },
        { docId: 'sub', userId: 'user-alice', permission: 'READ' },
      ],
      userId: 'user-alice',
      options: { includeDeleted: true },
    });
    expect(restoreAllowed.permission).toBe(DocPermission.READ);

    // Outsider to restricted folder cannot bypass via child ACL
    const outsiderBlocked = resolveDocumentAccess({
      doc,
      ancestors,
      workspaceMember: { role: UserRole.EDITOR },
      aclEntries: [{ docId: 'sub', userId: 'user-bob', permission: 'EDIT' }],
      userId: 'user-bob',
      options: { includeDeleted: true },
    });
    expect(outsiderBlocked.permission).toBe(DocPermission.NONE);
  });

  it('computes search visibility including restricted ancestor createdBy', () => {
    const vis = resolveSearchVisibility(
      {
        id: 'child',
        workspaceId: 'ws-1',
        treePath: '/secret/child/',
        isRestricted: false,
        createdBy: 'user-bob',
      },
      [{ id: 'secret', workspaceId: 'ws-1', isRestricted: true, createdBy: 'user-alice' }],
      [{ docId: 'secret', userId: 'user-charlie', permission: 'READ' }],
    );
    expect(vis.isRestricted).toBe(true);
    expect(vis.allowedUserIds).toEqual(expect.arrayContaining(['user-alice', 'user-charlie']));
  });

  it('preserves search visibility homomorphism with resolveDocumentAccess including explicit NONE denials', () => {
    const deniedCreatorVis = resolveSearchVisibility(
      {
        id: 'child',
        workspaceId: 'ws-1',
        treePath: '/secret/child/',
        isRestricted: false,
        createdBy: 'user-bob',
      },
      [{ id: 'secret', workspaceId: 'ws-1', isRestricted: true, createdBy: 'user-alice' }],
      [
        { docId: 'secret', userId: 'user-alice', permission: 'NONE' },
        { docId: 'secret', userId: 'user-charlie', permission: 'NONE' },
        { docId: 'secret', userId: 'user-dana', permission: 'READ' },
      ],
    );
    expect(deniedCreatorVis.isRestricted).toBe(true);
    expect(deniedCreatorVis.allowedUserIds).toEqual(['user-dana']);

    // Exhaustive lattice check across non-OWNER roles and ACL states
    const roles = [UserRole.ADMIN, UserRole.EDITOR, UserRole.VIEWER];
    const aclValues = [undefined, 'NONE', 'READ', 'EDIT'] as const;
    const creators = ['user-target', 'user-other'];
    for (const role of roles) {
      for (const isCreator of creators) {
        for (const boundaryAcl of aclValues) {
          for (const childAcl of aclValues) {
            const aclEntries = [
              ...(boundaryAcl ? [{ docId: 'secret', userId: 'user-target', permission: boundaryAcl }] : []),
              ...(childAcl ? [{ docId: 'child', userId: 'user-target', permission: childAcl }] : []),
            ];
            const doc = {
              id: 'child',
              workspaceId: 'ws-1',
              treePath: '/secret/child/',
              isRestricted: false,
              isDeleted: false,
              createdBy: 'user-other',
            };
            const ancestors = [
              { id: 'secret', workspaceId: 'ws-1', isRestricted: true, createdBy: isCreator },
            ];
            const access = resolveDocumentAccess({
              doc,
              ancestors,
              workspaceMember: { role },
              aclEntries,
              userId: 'user-target',
            });
            const visibility = resolveSearchVisibility(doc, ancestors, aclEntries);
            expect(visibility.allowedUserIds.includes('user-target')).toBe(
              access.permission !== DocPermission.NONE,
            );
          }
        }
      }
    }
  });

  it('enforces capability gates for history, ACLs, and comment resolution', () => {
    expect(canViewHistoryOrAudit(DocPermission.READ, false)).toBe(false);
    expect(canViewHistoryOrAudit(DocPermission.EDIT, false)).toBe(true);
    expect(canViewHistoryOrAudit(DocPermission.EDIT, true)).toBe(false);

    expect(canManageDocumentAcls(DocPermission.READ, 'u1', 'u1', false)).toBe(false);
    expect(canManageDocumentAcls(DocPermission.EDIT, 'u1', 'u1', false)).toBe(true);
    expect(canManageDocumentAcls(DocPermission.ADMIN, 'u2', 'u1', false)).toBe(true);

    expect(canResolveComment(DocPermission.READ, false, false)).toBe(false);
    expect(canResolveComment(DocPermission.READ, true, false)).toBe(true);
    expect(canResolveComment(DocPermission.READ, true, true)).toBe(false);
    expect(
      canResolveComment(DocPermission.READ, false, true, SharePermission.COMMENT),
    ).toBe(true);
    expect(canResolveComment(DocPermission.EDIT, false, false)).toBe(true);
  });

  it('resolves Redis URL from REDIS_URL or REDIS_HOST/PORT/PASSWORD', () => {
    expect(
      resolveRedisConnectionUrl({
        REDIS_URL: 'redis://custom:6380',
        REDIS_HOST: 'ignored',
      }),
    ).toBe('redis://custom:6380');

    expect(
      resolveRedisConnectionUrl({
        REDIS_HOST: 'redis.lan',
        REDIS_PORT: 6381,
        REDIS_PASSWORD: 'p@ss',
      }),
    ).toBe('redis://:p%40ss@redis.lan:6381');
  });
});
