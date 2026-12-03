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
