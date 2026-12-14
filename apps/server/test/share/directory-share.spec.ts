import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import {
  AuditAction,
  DocPermission,
  SharePermission,
  UserRole,
} from '@syncnote/shared';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { AuditService } from '../../src/modules/audit/audit.service';
import { JwtStrategy } from '../../src/modules/auth/jwt.strategy';
import { CommentService } from '../../src/modules/comment/comment.service';
import { DocumentService } from '../../src/modules/document/document.service';
import { ExportService } from '../../src/modules/export/export.service';
import { ShareController } from '../../src/modules/share/share.controller';
import { ShareService } from '../../src/modules/share/share.service';
import { LexoRankService } from '../../src/modules/tree/lexorank.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';

describe('Wave 2A (S-KB-1): Directory-Level Share Tree Pruning & Cross-Chapter Auth', () => {
  let shareController: ShareController;
  let shareService: ShareService;
  let documentService: DocumentService;
  let commentService: CommentService;
  let exportService: ExportService;
  let jwtService: JwtService;

  const docDb = new Map<string, any>();
  const shareDb = new Map<string, any>();
  const commentDb = new Map<string, any>();
  const auditLogs: any[] = [];
  let mockPrisma: any;
  let mockRedis: any;

  const seedTree = () => {
    const now = new Date('2026-12-10T10:00:00.000Z');
    docDb.clear();
    shareDb.clear();
    commentDb.clear();
    auditLogs.length = 0;

    // Outside ancestor & sibling in ws-1
    docDb.set('anc-top', {
      id: 'anc-top',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/anc-top/',
      rank: 'a00000',
      title: 'Top Workspace Folder',
      icon: '📁',
      contentAst: { type: 'doc', content: [] },
      contentMd: '',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-editor',
      createdAt: now,
      updatedAt: now,
    });
    docDb.set('sibling-doc', {
      id: 'sibling-doc',
      workspaceId: 'ws-1',
      parentId: 'anc-top',
      treePath: '/anc-top/sibling-doc/',
      rank: 'a00002',
      title: 'Outside Sibling',
      icon: null,
      contentAst: { type: 'doc', content: [] },
      contentMd: 'secret sibling',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-editor',
      createdAt: now,
      updatedAt: now,
    });

    // Shared root directory (has parentId 'anc-top' which must normalize to null)
    docDb.set('root-kb', {
      id: 'root-kb',
      workspaceId: 'ws-1',
      parentId: 'anc-top',
      treePath: '/anc-top/root-kb/',
      rank: 'a00001',
      title: 'Knowledge Base Root',
      icon: '📚',
      contentAst: { type: 'doc', content: [] },
      contentMd: '# KB Root',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-editor',
      createdAt: now,
      updatedAt: now,
    });

    // Public child B (rank 'b' sorts after 'a')
    docDb.set('child-b', {
      id: 'child-b',
      workspaceId: 'ws-1',
      parentId: 'root-kb',
      treePath: '/anc-top/root-kb/child-b/',
      rank: '0|10000b',
      title: 'Chapter B',
      icon: '📘',
      contentAst: { type: 'doc', content: [] },
      contentMd: 'Chapter B content',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-editor',
      createdAt: now,
      updatedAt: now,
    });

    // Public child A (rank 'a' sorts before 'b')
    docDb.set('child-a', {
      id: 'child-a',
      workspaceId: 'ws-1',
      parentId: 'root-kb',
      treePath: '/anc-top/root-kb/child-a/',
      rank: '0|10000a',
      title: 'Chapter A',
      icon: '📗',
      contentAst: { type: 'doc', content: [] },
      contentMd: 'Chapter A content',
      currentVersion: 1,
      isRestricted: false,
      isLocked: true,
      lockedBy: 'user-editor',
      isDeleted: false,
      createdBy: 'user-editor',
      createdAt: now,
      updatedAt: now,
    });

    // Public grandchild under child-a
    docDb.set('grandchild-a1', {
      id: 'grandchild-a1',
      workspaceId: 'ws-1',
      parentId: 'child-a',
      treePath: '/anc-top/root-kb/child-a/grandchild-a1/',
      rank: '0|100000',
      title: 'Section A.1',
      icon: null,
      contentAst: { type: 'doc', content: [] },
      contentMd: 'Section A.1 content',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-editor',
      createdAt: now,
      updatedAt: now,
    });

    // Restricted subtree under root-kb (must be completely pruned)
    docDb.set('child-secret', {
      id: 'child-secret',
      workspaceId: 'ws-1',
      parentId: 'root-kb',
      treePath: '/anc-top/root-kb/child-secret/',
      rank: '0|10000c',
      title: 'Restricted Chapter',
      icon: '🔒',
      contentAst: { type: 'doc', content: [] },
      contentMd: 'Top secret',
      currentVersion: 1,
      isRestricted: true,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-editor',
      createdAt: now,
      updatedAt: now,
    });
    docDb.set('grandchild-under-secret', {
      id: 'grandchild-under-secret',
      workspaceId: 'ws-1',
      parentId: 'child-secret',
      treePath: '/anc-top/root-kb/child-secret/grandchild-under-secret/',
      rank: '0|100000',
      title: 'Inherited Restricted Grandchild',
      icon: null,
      contentAst: { type: 'doc', content: [] },
      contentMd: 'Inherited secret',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-editor',
      createdAt: now,
      updatedAt: now,
    });

    // Deleted intermediate node + non-deleted child orphan under it (both pruned)
    docDb.set('child-deleted', {
      id: 'child-deleted',
      workspaceId: 'ws-1',
      parentId: 'root-kb',
      treePath: '/anc-top/root-kb/child-deleted/',
      rank: '0|10000d',
      title: 'Deleted Chapter',
      icon: null,
      contentAst: { type: 'doc', content: [] },
      contentMd: '',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: true,
      createdBy: 'user-editor',
      createdAt: now,
      updatedAt: now,
    });
    docDb.set('grandchild-under-deleted', {
      id: 'grandchild-under-deleted',
      workspaceId: 'ws-1',
      parentId: 'child-deleted',
      treePath: '/anc-top/root-kb/child-deleted/grandchild-under-deleted/',
      rank: '0|100000',
      title: 'Under Deleted Parent',
      icon: null,
      contentAst: { type: 'doc', content: [] },
      contentMd: 'Should be unreachable',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-editor',
      createdAt: now,
      updatedAt: now,
    });

    // Different workspace doc
    docDb.set('other-ws-doc', {
      id: 'other-ws-doc',
      workspaceId: 'ws-2',
      parentId: null,
      treePath: '/other-ws-doc/',
      rank: '0|100000',
      title: 'Other Workspace',
      icon: null,
      contentAst: { type: 'doc', content: [] },
      contentMd: '',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-other',
      createdAt: now,
      updatedAt: now,
    });
  };

  beforeEach(async () => {
    seedTree();
    const redisKv = new Map<string, string>();

    mockRedis = {
      get: jest.fn(async (key: string) => redisKv.get(key) ?? null),
      set: jest.fn(async (key: string, value: string) => {
        redisKv.set(key, value);
        return 'OK';
      }),
      del: jest.fn(async (key: string) => {
        redisKv.delete(key);
        return 1;
      }),
      isOptionalUnitTestBypass: jest.fn(() => true),
    };

    mockPrisma = {
      document: {
        findUnique: jest.fn(async ({ where }: any) => docDb.get(where.id) || null),
        findMany: jest.fn(async ({ where }: any) => {
          const all = [...docDb.values()];
          return all.filter((d) => {
            if (where.id?.in && !where.id.in.includes(d.id)) return false;
            if (where.workspaceId && d.workspaceId !== where.workspaceId) return false;
            if (where.isDeleted !== undefined && d.isDeleted !== where.isDeleted) return false;
            if (where.isRestricted !== undefined && d.isRestricted !== where.isRestricted) return false;
            if (where.treePath?.startsWith && !String(d.treePath || '').startsWith(where.treePath.startsWith)) {
              return false;
            }
            return true;
          });
        }),
      },
      documentShare: {
        create: jest.fn(async ({ data }: any) => {
          const record = {
            id: `share-${shareDb.size + 1}`,
            ...data,
            createdAt: new Date('2026-12-10T10:00:00.000Z'),
          };
          shareDb.set(data.shareToken, record);
          return record;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          [...shareDb.values()].filter((s) => s.docId === where.docId),
        ),
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.shareToken) {
            const s = shareDb.get(where.shareToken);
            if (!s) return null;
            return { ...s, document: docDb.get(s.docId) || null };
          }
          if (where.id) {
            for (const s of shareDb.values()) {
              if (s.id === where.id) return s;
            }
          }
          return null;
        }),
      },
      workspaceMember: {
        findUnique: jest.fn(async ({ where }: any) => {
          const { workspaceId, userId } = where.workspaceId_userId;
          if (workspaceId === 'ws-1' && userId === 'user-editor') {
            return { workspaceId, userId, role: UserRole.EDITOR };
          }
          return null;
        }),
      },
      documentAcl: {
        findMany: jest.fn(async () => []),
      },
      comment: {
        create: jest.fn(async ({ data }: any) => {
          const c = {
            id: `comment-${commentDb.size + 1}`,
            ...data,
            isResolved: false,
            author: null,
            createdAt: new Date('2026-12-10T10:01:00.000Z'),
            updatedAt: new Date('2026-12-10T10:01:00.000Z'),
          };
          commentDb.set(c.id, c);
          return c;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          [...commentDb.values()].filter((c) => c.docId === where.docId),
        ),
      },
    };

    const mockAudit = {
      recordLog: jest.fn(async (entry: any) => {
        auditLogs.push(entry);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ShareController],
      providers: [
        ShareService,
        DocumentService,
        CommentService,
        ExportService,
        DocumentPermissionGuard,
        LexoRankService,
        JwtService,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => {
              if (key === 'JWT_ACCESS_SECRET') return 'test_jwt_access_secret_32_bytes_len';
              return null;
            },
          },
        },
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        { provide: AuditService, useValue: mockAudit },
      ],
    }).compile();

    shareController = module.get<ShareController>(ShareController);
    shareService = module.get<ShareService>(ShareService);
    documentService = module.get<DocumentService>(DocumentService);
    commentService = module.get<CommentService>(CommentService);
    exportService = module.get<ExportService>(ExportService);
    jwtService = module.get<JwtService>(JwtService);
  });

  it('persists includeChildren, emits rootDocId/includeChildren in metadata/JWT/JwtStrategy, and logs audit details', async () => {
    const created = await shareService.createShare('root-kb', 'user-editor', {
      permission: SharePermission.COMMENT,
      includeChildren: true,
      allowExport: true,
    });
    expect(created.includeChildren).toBe(true);
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].action).toBe(AuditAction.SHARE_CREATE);
    expect(auditLogs[0].details.includeChildren).toBe(true);

    const listed = await shareService.getSharesByDoc('root-kb', 'user-editor');
    expect(listed[0].includeChildren).toBe(true);

    const meta = await shareService.getPublicShareMetadata(created.shareToken);
    expect(meta.rootDocId).toBe('root-kb');
    expect(meta.includeChildren).toBe(true);

    const auth = await shareService.verifySharePassword(created.shareToken);
    expect(auth.rootDocId).toBe('root-kb');
    expect(auth.includeChildren).toBe(true);

    const decoded: any = jwtService.decode(auth.shareAccessToken);
    expect(decoded).toMatchObject({
      shareId: created.id,
      shareToken: created.shareToken,
      rootDocId: 'root-kb',
      docId: 'root-kb',
      includeChildren: true,
      permission: SharePermission.COMMENT,
      allowExport: true,
      disableCopy: false,
      workspaceId: 'ws-1',
      tokenType: 'share',
    });

    const strategy = new JwtStrategy(
      { get: () => 'test_jwt_access_secret_32_bytes_len' } as any,
      mockPrisma,
      mockRedis,
    );
    const user: any = await strategy.validate(decoded);
    expect(user.sharePayload).toMatchObject({
      shareId: created.id,
      shareToken: created.shareToken,
      rootDocId: 'root-kb',
      docId: 'root-kb',
      includeChildren: true,
      workspaceId: 'ws-1',
    });
  });

  it('GET /shares/:token/tree prunes restricted & deleted subtrees, normalizes root parentId=null, sorts by rank, and minimizes fields', async () => {
    const share = await shareService.createShare('root-kb', 'user-editor', {
      includeChildren: true,
    });
    const auth = await shareService.verifySharePassword(share.shareToken);
    const decoded: any = jwtService.decode(auth.shareAccessToken);

    const tree = await shareController.getShareTree(share.shareToken, {
      user: { sharePayload: decoded },
    } as any);

    expect(tree.map((n) => n.id)).toEqual([
      'root-kb',
      'child-a',
      'child-b',
      'grandchild-a1',
    ]);
    expect(tree[0].parentId).toBeNull();
    expect(tree[0].isLocked).toBe(false);
    expect(tree[1].parentId).toBe('root-kb');
    expect(tree[1].isLocked).toBe(true);
    expect(tree[2].parentId).toBe('root-kb');
    expect(tree[3].parentId).toBe('child-a');

    for (const node of tree) {
      expect(Object.keys(node).sort()).toEqual([
        'icon',
        'id',
        'isLocked',
        'parentId',
        'rank',
        'title',
        'updatedAt',
      ]);
    }
  });

  it('GET /shares/:token/tree rejects includeChildren=false (403), mismatched token (403), and restricted/deleted/expired root (404)', async () => {
    const singleShare = await shareService.createShare('root-kb', 'user-editor', {
      includeChildren: false,
    });
    const singleAuth = await shareService.verifySharePassword(singleShare.shareToken);
    const singleDecoded: any = jwtService.decode(singleAuth.shareAccessToken);

    await expect(
      shareController.getShareTree(singleShare.shareToken, {
        user: { sharePayload: singleDecoded },
      } as any),
    ).rejects.toThrow(ForbiddenException);

    const dirShare = await shareService.createShare('root-kb', 'user-editor', {
      includeChildren: true,
    });
    const dirAuth = await shareService.verifySharePassword(dirShare.shareToken);
    const dirDecoded: any = jwtService.decode(dirAuth.shareAccessToken);

    await expect(
      shareController.getShareTree('tk_other_token', {
        user: { sharePayload: dirDecoded },
      } as any),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      shareController.getShareTree(dirShare.shareToken, {} as any),
    ).rejects.toThrow(ForbiddenException);

    // Restricted ancestor makes rootDoc 404
    docDb.get('anc-top').isRestricted = true;
    await expect(
      shareController.getShareTree(dirShare.shareToken, {
        user: { sharePayload: dirDecoded },
      } as any),
    ).rejects.toThrow(NotFoundException);
    docDb.get('anc-top').isRestricted = false;

    // Expired share returns 404
    shareDb.get(dirShare.shareToken).expiresAt = new Date(Date.now() - 1000);
    await expect(
      shareController.getShareTree(dirShare.shareToken, {
        user: { sharePayload: dirDecoded },
      } as any),
    ).rejects.toThrow(NotFoundException);
  });

  it('cross-chapter document, comment, and export access allows non-restricted descendants and returns 404 for restricted/deleted/outside docs', async () => {
    const share = await shareService.createShare('root-kb', 'user-editor', {
      permission: SharePermission.COMMENT,
      includeChildren: true,
      allowExport: true,
    });
    const auth = await shareService.verifySharePassword(share.shareToken);
    const sharePayload: any = jwtService.decode(auth.shareAccessToken);
    const guestUser = {
      id: `guest_${share.shareToken}`,
      username: '目录访客',
      isShareGuest: true,
      sharePayload,
    };

    // Allowed: root & non-restricted descendants
    const childDetail = await documentService.findById('grandchild-a1', '', sharePayload);
    expect(childDetail.id).toBe('grandchild-a1');
    expect(childDetail.effectivePermission).toBe(DocPermission.READ);

    const posted = await commentService.createComment('grandchild-a1', guestUser, {
      content: '子章节评论成功',
    });
    expect(posted.docId).toBe('grandchild-a1');
    const comments = await commentService.getCommentsByDoc('grandchild-a1', guestUser);
    expect(comments).toHaveLength(1);

    const exported = await exportService.exportDocument('child-a', 'markdown', guestUser);
    expect(exported.buffer.toString('utf8')).toContain('Chapter A content');

    // Denied (404): restricted node, child of restricted node, child of deleted node, outside sibling, outside workspace
    for (const blockedId of [
      'child-secret',
      'grandchild-under-secret',
      'grandchild-under-deleted',
      'sibling-doc',
      'anc-top',
      'other-ws-doc',
    ]) {
      await expect(
        documentService.findById(blockedId, '', sharePayload),
      ).rejects.toThrow(NotFoundException);
      await expect(
        commentService.createComment(blockedId, guestUser, { content: 'blocked' }),
      ).rejects.toThrow(NotFoundException);
      await expect(
        commentService.getCommentsByDoc(blockedId, guestUser),
      ).rejects.toThrow(NotFoundException);
      await expect(
        exportService.exportDocument(blockedId, 'markdown', guestUser),
      ).rejects.toThrow(NotFoundException);
    }

    // Live DB toggle includeChildren=false immediately blocks descendant access with 404
    shareDb.get(share.shareToken).includeChildren = false;
    await expect(
      documentService.findById('grandchild-a1', '', sharePayload),
    ).rejects.toThrow(NotFoundException);

    // Revoked share (documentShare.findUnique returns null) must fail closed on all endpoints
    shareDb.delete(share.shareToken);
    await expect(
      documentService.findById('root-kb', '', sharePayload),
    ).rejects.toThrow(NotFoundException);
    await expect(
      documentService.findById('grandchild-a1', '', sharePayload),
    ).rejects.toThrow(NotFoundException);
    await expect(
      commentService.createComment('root-kb', guestUser, { content: 'revoked' }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      commentService.getCommentsByDoc('root-kb', guestUser),
    ).rejects.toThrow(NotFoundException);
    await expect(
      exportService.exportDocument('root-kb', 'markdown', guestUser),
    ).rejects.toThrow(NotFoundException);
  });
});
