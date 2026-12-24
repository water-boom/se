import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AttachmentStatus, AuditAction, DocPermission, SharePermission, UserRole } from '@syncnote/shared';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { AttachmentService } from '../../src/modules/attachment/attachment.service';
import { CommentService } from '../../src/modules/comment/comment.service';
import { DocumentService } from '../../src/modules/document/document.service';
import { TrashService } from '../../src/modules/trash/trash.service';
import { VersionService } from '../../src/modules/version/version.service';
import { WorkspaceService } from '../../src/modules/workspace/workspace.service';

describe('Architecture Invariants Regression Suite', () => {
  it('blocks share links on documents inheriting restriction from an ancestor', async () => {
    const docs = new Map<string, any>([
      ['folder-r', { id: 'folder-r', workspaceId: 'ws-1', treePath: '/folder-r/', isRestricted: true, isDeleted: false }],
      ['child', { id: 'child', workspaceId: 'ws-1', parentId: 'folder-r', treePath: '/folder-r/child/', isRestricted: false, isDeleted: false }],
    ]);
    const mockPrisma: any = {
      document: {
        findUnique: jest.fn(async ({ where }: any) => docs.get(where.id) || null),
        findMany: jest.fn(async ({ where }: any) =>
          [...docs.values()].filter((d) => where.id?.in?.includes(d.id) && (!where.isRestricted || d.isRestricted)),
        ),
      },
      workspaceMember: { findUnique: jest.fn(async () => null) },
      documentAcl: { findMany: jest.fn(async () => []) },
    };

    const guard = new DocumentPermissionGuard(mockPrisma);
    const perm = await guard.resolveEffectivePermission('child', undefined, {
      docId: 'child',
      permission: SharePermission.READ,
    });
    expect(perm).toBe(DocPermission.NONE);
  });

  it('returns 404 (not 403) when non-member probes internal document via DocumentService.findById', async () => {
    const doc = {
      id: 'doc-secret',
      workspaceId: 'ws-1',
      treePath: '/doc-secret/',
      isDeleted: false,
      isRestricted: false,
    };
    const mockPrisma: any = {
      document: {
        findUnique: jest.fn(async () => doc),
        findMany: jest.fn(async () => []),
      },
      workspaceMember: { findUnique: jest.fn(async () => null) },
      documentAcl: { findMany: jest.fn(async () => []) },
    };

    const guard = new DocumentPermissionGuard(mockPrisma);
    const service = new DocumentService(mockPrisma, {} as any, guard);
    await expect(service.findById('doc-secret', 'outsider-1')).rejects.toThrow(NotFoundException);
  });

  it('inherits nearest restricted ancestor ACLs when orphan-rescuing a deleted child document', async () => {
    const docMap = new Map<string, any>([
      ['folder-secret', { id: 'folder-secret', workspaceId: 'ws-1', parentId: null, treePath: '/folder-secret/', isRestricted: true, isDeleted: true, createdBy: 'alice' }],
      ['child-doc', { id: 'child-doc', workspaceId: 'ws-1', parentId: 'folder-secret', treePath: '/folder-secret/child-doc/', isRestricted: false, isDeleted: true, createdBy: 'bob', rank: 'a00000', title: 'Child' }],
    ]);
    const aclRows: any[] = [
      { docId: 'folder-secret', userId: 'alice', permission: 'EDIT' },
      { docId: 'folder-secret', userId: 'carol', permission: 'READ' },
    ];
    const mockPrisma: any = {
      document: {
        findUnique: jest.fn(async ({ where }: any) => docMap.get(where.id) || null),
        findFirst: jest.fn(async () => null),
        findMany: jest.fn(async ({ where }: any) => {
          if (where.id?.in) {
            return [...docMap.values()].filter((d) => where.id.in.includes(d.id) && (!where.isRestricted || d.isRestricted));
          }
          if (where.treePath?.startsWith) {
            return [...docMap.values()].filter((d) => d.id !== where.id?.not && d.treePath.startsWith(where.treePath.startsWith));
          }
          return [];
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const cur = docMap.get(where.id);
          const next = { ...cur, ...data };
          docMap.set(where.id, next);
          return next;
        }),
      },
      workspaceMember: {
        findUnique: jest.fn(async () => ({ workspaceId: 'ws-1', userId: 'alice', role: UserRole.EDITOR })),
      },
      documentAcl: {
        findMany: jest.fn(async ({ where }: any) =>
          aclRows.filter((a) => (where.docId?.in ? where.docId.in.includes(a.docId) : a.docId === where.docId) && (!where.userId || a.userId === where.userId)),
        ),
        createMany: jest.fn(async ({ data }: any) => {
          aclRows.push(...data);
          return { count: data.length };
        }),
      },
    };
    const mockLexoRank: any = { generateBetween: jest.fn(() => 'n00000') };
    const guard = new DocumentPermissionGuard(mockPrisma);
    const trashService = new TrashService(mockPrisma, mockLexoRank, guard);

    const restored = await trashService.restoreDocument('child-doc', 'alice');
    expect(restored.parentId).toBeNull();
    expect(restored.isRestricted).toBe(true);
    expect(aclRows.some((a) => a.docId === 'child-doc' && a.userId === 'carol')).toBe(true);
  });

  it('blocks ACL changes while the document is freeze-locked', async () => {
    const doc = {
      id: 'doc-locked',
      workspaceId: 'ws-1',
      treePath: '/doc-locked/',
      isRestricted: false,
      isDeleted: false,
      isLocked: true,
      createdBy: 'alice',
      title: 'Locked',
    };
    const mockPrisma: any = {
      $transaction: jest.fn(async (cb: any) => cb(mockPrisma)),
      $queryRaw: jest.fn(async () => [{ id: 'doc-locked' }]),
      document: {
        findUnique: jest.fn(async () => doc),
        findMany: jest.fn(async () => []),
        update: jest.fn(async () => doc),
      },
      workspaceMember: {
        findUnique: jest.fn(async () => ({ workspaceId: 'ws-1', userId: 'alice', role: UserRole.OWNER })),
        findMany: jest.fn(async () => []),
      },
      documentAcl: {
        findMany: jest.fn(async () => []),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      documentShare: { deleteMany: jest.fn() },
    };
    const guard = new DocumentPermissionGuard(mockPrisma);
    const service = new DocumentService(mockPrisma, {} as any, guard);

    await expect(
      service.setAcls('doc-locked', 'alice', { isRestricted: false, whitelist: [] } as any),
    ).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.document.update).not.toHaveBeenCalled();
  });

  it('clears removed member ACLs/shares and writes an audit record', async () => {
    const prisma: any = {
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
      workspace: {
        findUnique: jest.fn(async () => ({ id: 'ws-1', ownerId: 'owner-1', name: 'W', slug: 'w' })),
      },
      workspaceMember: {
        findUnique: jest.fn(async () => ({ id: 'm-admin', userId: 'admin-1', role: UserRole.ADMIN })),
        findFirst: jest.fn(async () => ({
          id: 'm-target',
          userId: 'target-1',
          role: UserRole.EDITOR,
          user: { id: 'target-1', username: 'target', email: 't@example.com', avatarUrl: null },
        })),
        delete: jest.fn(async () => ({})),
      },
      document: {
        findMany: jest.fn(async () => [{ id: 'doc-1' }, { id: 'doc-2' }]),
      },
      documentAcl: {
        findMany: jest.fn(async () => [{ docId: 'doc-1' }]),
        deleteMany: jest.fn(async () => ({ count: 1 })),
      },
      documentShare: {
        findMany: jest.fn(async () => [{ docId: 'doc-1' }]),
        deleteMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const redis: any = { publish: jest.fn(async () => 1) };
    const audit: any = { recordLog: jest.fn(async () => undefined) };
    const service = new WorkspaceService(prisma, redis, audit);

    await service.removeMember('ws-1', 'admin-1', 'target-1');

    expect(prisma.workspaceMember.delete).toHaveBeenCalledWith({ where: { id: 'm-target' } });
    expect(prisma.documentAcl.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'target-1', docId: { in: ['doc-1', 'doc-2'] } },
    });
    expect(prisma.documentShare.deleteMany).toHaveBeenCalledWith({
      where: { createdBy: 'target-1', docId: { in: ['doc-1', 'doc-2'] } },
    });
    expect(audit.recordLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.MEMBER_REMOVE, workspaceId: 'ws-1' }),
    );
    expect(redis.publish).toHaveBeenCalledWith(
      'channel:doc:acl_changed',
      expect.stringContaining('doc-1'),
    );
  });

  it('enforces SHA-256 verification on AttachmentService.confirmUpload when Minio inspectObject is available', async () => {
    const att = {
      id: 'att-sha',
      workspaceId: 'ws-1',
      docId: 'doc-1',
      filename: 'test.bin',
      fileSize: BigInt(12),
      mimeType: 'application/octet-stream',
      fileSha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      fileKey: 'workspaces/ws-1/attachments/test.bin',
      status: AttachmentStatus.PENDING,
      removedAt: null,
      createdBy: 'user-1',
      createdAt: new Date(),
    };
    const mockPrisma: any = {
      document: {
        findUnique: jest.fn(async () => ({
          id: 'doc-1',
          workspaceId: 'ws-1',
          treePath: '/doc-1/',
          isDeleted: false,
          isLocked: false,
          isRestricted: false,
          createdBy: 'user-1',
        })),
        findMany: jest.fn(async () => []),
      },
      workspaceMember: {
        findUnique: jest.fn(async () => ({
          workspaceId: 'ws-1',
          userId: 'user-1',
          role: UserRole.EDITOR,
        })),
      },
      documentAcl: { findMany: jest.fn(async () => []) },
      attachment: {
        findUnique: jest.fn(async () => att),
        updateMany: jest.fn(async () => ({ count: 1 })),
        count: jest.fn(async () => 0),
      },
      auditLog: { create: jest.fn(async () => ({})) },
    };
    const mockMinio: any = {
      inspectObject: jest.fn(async () => ({
        size: 12,
        sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      })),
    };
    const service = new AttachmentService(mockPrisma, mockMinio, new DocumentPermissionGuard(mockPrisma));

    await expect(service.confirmUpload('user-1', { attachmentId: 'att-sha' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('restores snapshot title in VersionService.restoreVersion', async () => {
    const doc = {
      id: 'doc-v',
      workspaceId: 'ws-1',
      title: 'Current Edited Title',
      contentAst: { type: 'doc', content: [{ type: 'paragraph' }] },
      contentMd: 'edited',
      currentVersion: 2,
      isDeleted: false,
      isLocked: false,
    };
    const versions = [
      { id: 'v2', docId: 'doc-v', versionNum: 2, title: 'Current Edited Title', contentAst: doc.contentAst, contentMd: 'edited' },
      { id: 'v1', docId: 'doc-v', versionNum: 1, title: 'Original Historical Title', contentAst: { type: 'doc', content: [] }, contentMd: 'original' },
    ];
    let updatedTitle = '';
    const mockPrisma: any = {
      document: {
        findUnique: jest.fn(async () => doc),
        findMany: jest.fn(async () => []),
        update: jest.fn(async ({ data }: any) => {
          updatedTitle = data.title;
          return { ...doc, ...data };
        }),
      },
      documentVersion: {
        findFirst: jest.fn(async ({ orderBy }: any) => orderBy ? versions[0] : versions[1]),
        create: jest.fn(async ({ data }: any) => data),
      },
      documentCollabState: { upsert: jest.fn(async () => ({})) },
      workspaceMember: { findUnique: jest.fn(async () => ({ role: UserRole.EDITOR })) },
      documentAcl: { findMany: jest.fn(async () => []) },
    };
    const guard = new DocumentPermissionGuard(mockPrisma);
    const redis: any = { publish: jest.fn(async () => 1) };
    const versionService = new VersionService(mockPrisma, redis, guard);

    await versionService.restoreVersion('doc-v', '1', 'user-1');
    expect(updatedTitle).toBe('Original Historical Title');
  });

  it('blocks VIEWER who is not the comment author from resolving comments', async () => {
    const comment = {
      id: 'c-1',
      docId: 'doc-1',
      authorId: 'user-author',
      content: 'Fix this',
      isResolved: false,
    };
    const doc = {
      id: 'doc-1',
      workspaceId: 'ws-1',
      treePath: '/doc-1/',
      isDeleted: false,
      isRestricted: false,
    };
    const mockPrisma: any = {
      comment: { findUnique: jest.fn(async () => comment) },
      document: {
        findUnique: jest.fn(async () => doc),
        findMany: jest.fn(async () => []),
      },
      workspaceMember: {
        findUnique: jest.fn(async () => ({ role: UserRole.VIEWER })),
      },
      documentAcl: { findMany: jest.fn(async () => []) },
    };
    const guard = new DocumentPermissionGuard(mockPrisma);
    const service = new CommentService(mockPrisma, guard);

    await expect(
      service.resolveComment('c-1', { id: 'other-viewer' }, { isResolved: true }),
    ).rejects.toThrow(ForbiddenException);
  });
});
