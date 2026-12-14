import JSZip = require('jszip');
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { DocPermission, SharePermission, UserRole } from '@syncnote/shared';
import { CommentService } from '../../src/modules/comment/comment.service';
import { CommentController } from '../../src/modules/comment/comment.controller';
import { ExportService } from '../../src/modules/export/export.service';
import { ExportController } from '../../src/modules/export/export.controller';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { PrismaService } from '../../src/prisma/prisma.service';
import { BusinessException } from '../../src/common/exceptions/business.exception';

describe('Task-23: Document Inline Comment Tree & Multi-format Offline Export (export.spec.ts)', () => {
  let commentService: CommentService;
  let commentController: CommentController;
  let exportService: ExportService;
  let exportController: ExportController;
  let permissionGuard: DocumentPermissionGuard;

  // In-memory test databases
  const documentDb = new Map<string, any>();
  const commentDb = new Map<string, any>();
  const shareDb = new Map<string, any>();
  const userDb = new Map<string, any>();
  const memberDb = new Map<string, any>();
  const aclDb = new Map<string, any>();

  let mockPrisma: any;

  beforeEach(async () => {
    documentDb.clear();
    commentDb.clear();
    shareDb.clear();
    userDb.clear();
    memberDb.clear();
    aclDb.clear();

    // 1. Seed users
    userDb.set('user-owner', {
      id: 'user-owner',
      username: '空间所有者',
      email: 'owner@syncnote.com',
      avatarUrl: 'https://avatar.com/owner.png',
    });
    userDb.set('user-editor', {
      id: 'user-editor',
      username: '核心研发者',
      email: 'editor@syncnote.com',
      avatarUrl: 'https://avatar.com/editor.png',
    });
    userDb.set('user-viewer', {
      id: 'user-viewer',
      username: '普通查阅者',
      email: 'viewer@syncnote.com',
      avatarUrl: 'https://avatar.com/viewer.png',
    });
    userDb.set('user-other', {
      id: 'user-other',
      username: '无关路人',
      email: 'other@syncnote.com',
      avatarUrl: null,
    });

    // 2. Seed workspace members
    memberDb.set('ws-1_user-owner', {
      workspaceId: 'ws-1',
      userId: 'user-owner',
      role: UserRole.OWNER,
    });
    memberDb.set('ws-1_user-editor', {
      workspaceId: 'ws-1',
      userId: 'user-editor',
      role: UserRole.EDITOR,
    });
    memberDb.set('ws-1_user-viewer', {
      workspaceId: 'ws-1',
      userId: 'user-viewer',
      role: UserRole.VIEWER,
    });

    // 3. Seed documents
    documentDb.set('doc-normal', {
      id: 'doc-normal',
      workspaceId: 'ws-1',
      title: '高可用协同架构技术白皮书',
      contentMd: '# 高可用协同架构技术白皮书\n\n> 本文档描述分布式协同系统核心原理。\n\n## 1. 架构总览\n- Yjs CRDT\n- Redis 租约锁\n\n```typescript\nconst hello = "world";\n```\n',
      contentAst: { type: 'doc', content: [] },
      isDeleted: false,
      isRestricted: false,
      treePath: '/doc-normal/',
      createdBy: 'user-editor',
    });

    documentDb.set('doc-restricted', {
      id: 'doc-restricted',
      workspaceId: 'ws-1',
      title: '商业机密绝密报告',
      contentMd: '# 商业机密绝密报告\n\n严禁向外泄漏。',
      contentAst: { type: 'doc', content: [] },
      isDeleted: false,
      isRestricted: true,
      treePath: '/doc-restricted/',
      createdBy: 'user-owner',
    });

    documentDb.set('doc-deleted', {
      id: 'doc-deleted',
      workspaceId: 'ws-1',
      title: '已废弃回收站文档',
      contentMd: '# 废弃文档',
      contentAst: { type: 'doc', content: [] },
      isDeleted: true,
      isRestricted: false,
      treePath: '/doc-deleted/',
      createdBy: 'user-editor',
    });

    // 4. Mock Prisma Service
    mockPrisma = {
      user: {
        findUnique: jest.fn(async ({ where }: any) => {
          return userDb.get(where.id) || null;
        }),
        upsert: jest.fn(async ({ where, create, update }: any) => {
          let u = userDb.get(where.id);
          if (u) {
            u = { ...u, ...update };
            userDb.set(where.id, u);
            return u;
          }
          for (const existingUser of userDb.values()) {
            if (existingUser.email === create.email && existingUser.id !== where.id) {
              throw new Error(`Unique constraint failed on the fields: (email)`);
            }
          }
          userDb.set(where.id, create);
          return create;
        }),
      },
      document: {
        findUnique: jest.fn(async ({ where }: any) => {
          return documentDb.get(where.id) || null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          const list: any[] = [];
          const ids = where.id?.in || [];
          for (const id of ids) {
            const d = documentDb.get(id);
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
          return memberDb.get(key) || null;
        }),
      },
      documentAcl: {
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.docId_userId.docId}_${where.docId_userId.userId}`;
          return aclDb.get(key) || null;
        }),
      },
      documentShare: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.shareToken) {
            return shareDb.get(where.shareToken) || null;
          }
          return null;
        }),
      },
      comment: {
        findUnique: jest.fn(async ({ where }: any) => {
          const c = commentDb.get(where.id);
          if (!c) return null;
          return {
            ...c,
            author: userDb.get(c.authorId) || null,
          };
        }),
        findMany: jest.fn(async ({ where, orderBy }: any) => {
          const list: any[] = [];
          for (const c of commentDb.values()) {
            if (where.docId && c.docId !== where.docId) continue;
            if (where.parentId?.in && !where.parentId.in.includes(c.parentId)) continue;
            list.push({
              ...c,
              author: userDb.get(c.authorId) || null,
            });
          }
          // Sort by createdAt ASC
          list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
          return list;
        }),
        create: jest.fn(async ({ data, include }: any) => {
          const id = `comment-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const record = {
            id,
            ...data,
            isResolved: false,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          commentDb.set(id, record);
          return {
            ...record,
            author: userDb.get(record.authorId) || null,
          };
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const existing = commentDb.get(where.id);
          if (!existing) return null;
          const updated = {
            ...existing,
            ...data,
            updatedAt: new Date(),
          };
          commentDb.set(where.id, updated);
          return {
            ...updated,
            author: userDb.get(updated.authorId) || null,
          };
        }),
        delete: jest.fn(async ({ where }: any) => {
          const c = commentDb.get(where.id);
          commentDb.delete(where.id);
          return c;
        }),
        deleteMany: jest.fn(async ({ where }: any) => {
          let count = 0;
          for (const [id, c] of Array.from(commentDb.entries())) {
            if (where.id?.in && where.id.in.includes(id)) {
              commentDb.delete(id);
              count++;
            } else if (where.parentId && c.parentId === where.parentId) {
              commentDb.delete(id);
              count++;
            }
          }
          return { count };
        }),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [CommentController, ExportController],
      providers: [
        CommentService,
        ExportService,
        DocumentPermissionGuard,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    commentService = module.get<CommentService>(CommentService);
    commentController = module.get<CommentController>(CommentController);
    exportService = module.get<ExportService>(ExportService);
    exportController = module.get<ExportController>(ExportController);
    permissionGuard = module.get<DocumentPermissionGuard>(DocumentPermissionGuard);
  });

  // ============================================================================
  // 1. 文档行内划词批注与楼中楼讨论树 (API-44~47)
  // ============================================================================
  describe('Comment Module: Inline Text Annotation & Nested Discussions (API-44~47)', () => {
    it('API-44: allows workspace member (viewer/editor) to post full document comment', async () => {
      const comment = await commentService.createComment('doc-normal', { id: 'user-viewer' }, {
        content: '这份架构规范写得非常清晰！',
      });

      expect(comment.id).toBeDefined();
      expect(comment.docId).toBe('doc-normal');
      expect(comment.content).toBe('这份架构规范写得非常清晰！');
      expect(comment.isResolved).toBe(false);
      expect(comment.authorId).toBe('user-viewer');
      expect(comment.authorName).toBe('普通查阅者');
      expect(comment.authorAvatar).toBe('https://avatar.com/viewer.png');
      expect(comment.parentId).toBeNull();
      expect(comment.anchorMarkId).toBeNull();
    });

    it('API-44: allows editor to post inline text annotation with anchorMarkId', async () => {
      const comment = await commentService.createComment('doc-normal', { id: 'user-editor' }, {
        content: '建议此处补充租约锁超时释放的时间常数说明',
        anchorMarkId: 'mark-anchor-1001',
      });

      expect(comment.anchorMarkId).toBe('mark-anchor-1001');
      expect(comment.content).toContain('建议此处补充租约锁');
    });

    it('API-44: allows share guest with COMMENT permission to post comment', async () => {
      shareDb.set('tk_guest_comment', {
        id: 'share-guest-comment',
        docId: 'doc-normal',
        shareToken: 'tk_guest_comment',
        allowExport: true,
        permission: SharePermission.COMMENT,
      });

      const guestUser = {
        id: 'guest_token_123',
        username: '外部评审专家',
        isShareGuest: true,
        sharePayload: {
          docId: 'doc-normal',
          permission: SharePermission.COMMENT,
          shareToken: 'tk_guest_comment',
          allowExport: true,
        },
      };

      const comment = await commentService.createComment('doc-normal', guestUser, {
        content: '外部评审意见：CRDT 算法选型合理。',
      });

      expect(comment.id).toBeDefined();
      expect(comment.content).toContain('外部评审意见');
      expect(comment.authorName).toBe('外部评审专家');
    });

    it('API-44: rejects share guest with READ-only permission from posting comment (403 Forbidden)', async () => {
      shareDb.set('tk_guest_read', {
        id: 'share-guest-read',
        docId: 'doc-normal',
        shareToken: 'tk_guest_read',
        allowExport: true,
        permission: SharePermission.READ,
      });

      const readOnlyGuest = {
        id: 'guest_readonly',
        username: '只读访客',
        isShareGuest: true,
        sharePayload: {
          docId: 'doc-normal',
          permission: SharePermission.READ,
          shareToken: 'tk_guest_read',
          allowExport: true,
        },
      };

      await expect(
        commentService.createComment('doc-normal', readOnlyGuest, {
          content: '尝试只读评论',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('API-44: throws 404 for deleted or non-existent documents (Safe 404 Obfuscation)', async () => {
      await expect(
        commentService.createComment('doc-deleted', { id: 'user-editor' }, {
          content: '在已删除文档上评论',
        }),
      ).rejects.toThrow(NotFoundException);

      await expect(
        commentService.createComment('doc-not-exist', { id: 'user-editor' }, {
          content: '在不存在文档上评论',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('API-44: throws 404 when parent comment belongs to another doc or does not exist', async () => {
      await expect(
        commentService.createComment('doc-normal', { id: 'user-editor' }, {
          content: '回复不存在的父评论',
          parentId: 'non-existent-comment-id',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('API-45: retrieves comments and recursively builds nested discussion tree with replies', async () => {
      // 1. Create a root comment
      const root1 = await commentService.createComment('doc-normal', { id: 'user-viewer' }, {
        content: '顶级讨论 1: 锁的超时时间是多少？',
        anchorMarkId: 'mark-001',
      });

      // 2. Reply to root 1
      const reply1 = await commentService.createComment('doc-normal', { id: 'user-editor' }, {
        content: '回复楼中楼: 默认 TTL 为 60 秒。',
        parentId: root1.id,
      });

      // 3. Second reply to root 1
      const reply2 = await commentService.createComment('doc-normal', { id: 'user-owner' }, {
        content: '管理员补充: 每 20 秒上报一次心跳续期。',
        parentId: root1.id,
      });

      // 4. Another root comment
      const root2 = await commentService.createComment('doc-normal', { id: 'user-viewer' }, {
        content: '顶级讨论 2: 是否支持离线缓存？',
      });

      // Query comments tree
      const tree = await commentService.getCommentsByDoc('doc-normal', { id: 'user-viewer' });

      expect(tree).toHaveLength(2);
      expect(tree[0].id).toBe(root1.id);
      expect(tree[0].replies).toHaveLength(2);
      expect(tree[0].replies![0].id).toBe(reply1.id);
      expect(tree[0].replies![0].authorName).toBe('核心研发者');
      expect(tree[0].replies![1].id).toBe(reply2.id);
      expect(tree[0].replies![1].authorName).toBe('空间所有者');

      expect(tree[1].id).toBe(root2.id);
      expect(tree[1].replies).toHaveLength(0);
    });

    it('API-46: toggles or sets resolved status on comment', async () => {
      const comment = await commentService.createComment('doc-normal', { id: 'user-viewer' }, {
        content: '请修改这里的笔误',
        anchorMarkId: 'mark-typo',
      });

      expect(comment.isResolved).toBe(false);

      // Toggle to resolved
      const resolved = await commentService.resolveComment(comment.id, { id: 'user-editor' });
      expect(resolved.isResolved).toBe(true);

      // Explicitly set to false
      const reopened = await commentService.resolveComment(comment.id, { id: 'user-editor' }, {
        isResolved: false,
      });
      expect(reopened.isResolved).toBe(false);

      // Explicitly set to true
      const resolvedAgain = await commentService.resolveComment(comment.id, { id: 'user-editor' }, {
        isResolved: true,
      });
      expect(resolvedAgain.isResolved).toBe(true);
    });

    it('API-47: allows author to delete their own comment and cascades to replies', async () => {
      const parent = await commentService.createComment('doc-normal', { id: 'user-viewer' }, {
        content: '这是作者自己发的父评论',
      });

      const reply = await commentService.createComment('doc-normal', { id: 'user-editor' }, {
        content: '这是子回复',
        parentId: parent.id,
      });

      expect(commentDb.has(parent.id)).toBe(true);
      expect(commentDb.has(reply.id)).toBe(true);

      // Author deletes their own comment
      const res = await commentService.deleteComment(parent.id, { id: 'user-viewer' });
      expect(res.success).toBe(true);

      // Both parent and its replies are cascade deleted
      expect(commentDb.has(parent.id)).toBe(false);
      expect(commentDb.has(reply.id)).toBe(false);
    });

    it('API-47: allows workspace editor or owner to delete any comment', async () => {
      const comment = await commentService.createComment('doc-normal', { id: 'user-viewer' }, {
        content: '普通访客发表的不合规评论',
      });

      // Editor deletes viewer's comment
      const res = await commentService.deleteComment(comment.id, { id: 'user-editor' });
      expect(res.success).toBe(true);
      expect(commentDb.has(comment.id)).toBe(false);
    });

    it('API-44: allows multiple share guests with different tokens to comment without email collision', async () => {
      shareDb.set('token_alpha', {
        id: 'share-alpha',
        docId: 'doc-normal',
        shareToken: 'token_alpha',
        allowExport: true,
        permission: SharePermission.COMMENT,
      });
      shareDb.set('token_beta', {
        id: 'share-beta',
        docId: 'doc-normal',
        shareToken: 'token_beta',
        allowExport: true,
        permission: SharePermission.COMMENT,
      });

      const guest1 = {
        id: 'guest_token_alpha',
        username: '评审人甲',
        isShareGuest: true,
        sharePayload: {
          docId: 'doc-normal',
          permission: SharePermission.COMMENT,
          shareToken: 'token_alpha',
          allowExport: true,
        },
      };

      const guest2 = {
        id: 'guest_token_beta',
        username: '评审人乙',
        isShareGuest: true,
        sharePayload: {
          docId: 'doc-normal',
          permission: SharePermission.COMMENT,
          shareToken: 'token_beta',
          allowExport: true,
        },
      };

      const c1 = await commentService.createComment('doc-normal', guest1, {
        content: '甲的评审意见',
      });
      const c2 = await commentService.createComment('doc-normal', guest2, {
        content: '乙的评审意见',
      });

      expect(c1.id).toBeDefined();
      expect(c2.id).toBeDefined();
      expect(c1.authorId).toBeNull();
      expect(c2.authorId).toBeNull();
      expect(c1.isGuest).toBe(true);
      expect(c2.isGuest).toBe(true);
      expect(c1.authorName).toBe('评审人甲');
      expect(c2.authorName).toBe('评审人乙');
    });

    it('API-46: rejects read-only share guest from resolving comment (403 Forbidden)', async () => {
      shareDb.set('tk_readonly', {
        id: 'share-readonly',
        docId: 'doc-normal',
        shareToken: 'tk_readonly',
        allowExport: true,
        permission: SharePermission.READ,
      });

      const comment = await commentService.createComment('doc-normal', { id: 'user-viewer' }, {
        content: '待解决问题',
      });

      const readOnlyGuest = {
        id: 'guest_readonly_resolver',
        isShareGuest: true,
        sharePayload: {
          docId: 'doc-normal',
          permission: SharePermission.READ,
          shareToken: 'tk_readonly',
          allowExport: true,
        },
      };

      await expect(
        commentService.resolveComment(comment.id, readOnlyGuest, { isResolved: true }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('API-47: multi-level cascade deletion cleans up root, child, and grandchild replies', async () => {
      const root = await commentService.createComment('doc-normal', { id: 'user-viewer' }, {
        content: '祖先评论',
      });
      const child = await commentService.createComment('doc-normal', { id: 'user-editor' }, {
        content: '一级子回复',
        parentId: root.id,
      });
      const grandChild = await commentService.createComment('doc-normal', { id: 'user-owner' }, {
        content: '二级孙回复',
        parentId: child.id,
      });

      expect(commentDb.has(root.id)).toBe(true);
      expect(commentDb.has(child.id)).toBe(true);
      expect(commentDb.has(grandChild.id)).toBe(true);

      const del = await commentService.deleteComment(root.id, { id: 'user-viewer' });
      expect(del.success).toBe(true);

      expect(commentDb.has(root.id)).toBe(false);
      expect(commentDb.has(child.id)).toBe(false);
      expect(commentDb.has(grandChild.id)).toBe(false);
    });

    it('API-47: forbids unauthorized viewer from deleting another user’s comment (403 Forbidden)', async () => {
      const editorComment = await commentService.createComment('doc-normal', { id: 'user-editor' }, {
        content: '研发者发表的评论',
      });

      // Another viewer tries to delete editor's comment
      await expect(
        commentService.deleteComment(editorComment.id, { id: 'user-viewer' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('API-47: throws 404 when deleting comment on deleted document or without permission', async () => {
      const comment = await commentService.createComment('doc-normal', { id: 'user-editor' }, {
        content: '测试评论',
      });

      // User with no permission on restricted document
      await expect(
        commentService.deleteComment(comment.id, { id: 'user-other' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ============================================================================
  // 2. 多格式纯本地离线导出引擎 (API-61)
  // ============================================================================
  describe('Export Module: Multi-Format Pure Offline Export Engine (API-61)', () => {
    it('API-61: exports document in Markdown format with standard UTF-8 headers', async () => {
      const result = await exportService.exportDocument('doc-normal', 'markdown', {
        id: 'user-viewer',
      });

      expect(result.contentType).toBe('text/markdown; charset=utf-8');
      expect(result.filename).toBe('高可用协同架构技术白皮书.md');
      expect(Buffer.isBuffer(result.buffer)).toBe(true);

      const content = result.buffer.toString('utf-8');
      expect(content).toContain('# 高可用协同架构技术白皮书');
      expect(content).toContain('Yjs CRDT');
      expect(content).toContain('Redis 租约锁');
    });

    it('API-61: exports document in HTML format with complete typography and inline CSS', async () => {
      const result = await exportService.exportDocument('doc-normal', 'html', {
        id: 'user-viewer',
      });

      expect(result.contentType).toBe('text/html; charset=utf-8');
      expect(result.filename).toBe('高可用协同架构技术白皮书.html');

      const html = result.buffer.toString('utf-8');
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('<title>高可用协同架构技术白皮书</title>');
      expect(html).toContain('<style>');
      expect(html).toContain('font-family: -apple-system');
      expect(html).toContain('<h2>1. 架构总览</h2>');
      expect(html).toContain('<li>Yjs CRDT</li>');
      expect(html).toContain('<pre><code class="language-typescript">');
    });

    it('API-61: exports document in HTML with Windows CRLF newlines correctly formatting code blocks', async () => {
      documentDb.set('doc-crlf', {
        id: 'doc-crlf',
        workspaceId: 'ws-1',
        title: 'CRLF测试文档',
        contentMd: '# CRLF测试\r\n\r\n```json\r\n{\r\n  "test": true\r\n}\r\n```\r\n',
        isDeleted: false,
        isRestricted: false,
        treePath: '/doc-crlf/',
        createdBy: 'user-editor',
      });

      const result = await exportService.exportDocument('doc-crlf', 'html', {
        id: 'user-viewer',
      });
      const html = result.buffer.toString('utf-8');
      expect(html).toContain('<pre><code class="language-json">');
      expect(html).toContain('&quot;test&quot;: true');
      expect(html).not.toContain('<p><pre>');
    });

    it('API-61: exports document in HTML correctly rendering inline and standalone images', async () => {
      documentDb.set('doc-image', {
        id: 'doc-image',
        workspaceId: 'ws-1',
        title: '包含图片的架构文档',
        contentMd: '# 架构图解\n\n架构设计如下：\n\n![时序流程图](https://minio.local/syncnote-assets/flow.png)\n',
        isDeleted: false,
        isRestricted: false,
        treePath: '/doc-image/',
        createdBy: 'user-editor',
      });

      const result = await exportService.exportDocument('doc-image', 'html', {
        id: 'user-viewer',
      });
      const html = result.buffer.toString('utf-8');
      expect(html).toContain('<img src="https://minio.local/syncnote-assets/flow.png" alt="时序流程图"');
      expect(html).toContain('border-radius: 8px');
    });

    it('API-61: exports document in PDF format generating compliant PDF binary stream with line wrapping', async () => {
      const result = await exportService.exportDocument('doc-normal', 'pdf', {
        id: 'user-viewer',
      });

      expect(result.contentType).toBe('application/pdf');
      expect(result.filename).toBe('高可用协同架构技术白皮书.pdf');
      expect(Buffer.isBuffer(result.buffer)).toBe(true);

      const pdfHeader = result.buffer.slice(0, 8).toString('utf-8');
      expect(pdfHeader).toContain('%PDF-1.4');

      const pdfContent = result.buffer.toString('utf-8');
      expect(pdfContent).toContain('/FontFile3'); // A real embedded font, including CJK glyphs.

      const pdfTrailer = result.buffer.slice(-30).toString('utf-8');
      expect(pdfTrailer).toContain('%%EOF');
    });

    it('API-61: exports document in DOCX format generating compliant OpenXML archive with sectPr', async () => {
      const result = await exportService.exportDocument('doc-normal', 'docx', {
        id: 'user-viewer',
      });

      expect(result.contentType).toBe(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      expect(result.filename).toBe('高可用协同架构技术白皮书.docx');
      expect(Buffer.isBuffer(result.buffer)).toBe(true);

      // PKZip header signature: PK\x03\x04
      expect(result.buffer[0]).toBe(0x50);
      expect(result.buffer[1]).toBe(0x4b);
      expect(result.buffer[2]).toBe(0x03);
      expect(result.buffer[3]).toBe(0x04);

      const zip = await JSZip.loadAsync(result.buffer);
      const docxStr = await zip.file('word/document.xml')!.async('string');
      expect(docxStr).toContain('w:sectPr');
      expect(docxStr).toContain('xml:space="preserve"');
    });

    it('API-61: throws 400 BadRequest when unsupported format is requested', async () => {
      await expect(
        exportService.exportDocument('doc-normal', 'exe', { id: 'user-viewer' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('API-61: throws 404 when exporting deleted or restricted document without access', async () => {
      await expect(
        exportService.exportDocument('doc-deleted', 'markdown', { id: 'user-editor' }),
      ).rejects.toThrow(NotFoundException);

      // Unrelated user tries to export restricted document
      await expect(
        exportService.exportDocument('doc-restricted', 'markdown', { id: 'user-other' }),
      ).rejects.toThrow(NotFoundException);
    });

    // ============================================================================
    // 受控外链防导出铁律 (Anti-Export Iron Rule)
    // ============================================================================
    it('Anti-Export Iron Rule: blocks export with 403 Forbidden when share link has allowExport === false', async () => {
      shareDb.set('tk_no_export', {
        id: 'share-no-export',
        docId: 'doc-normal',
        shareToken: 'tk_no_export',
        allowExport: false,
        permission: SharePermission.READ,
      });

      const guestUser = {
        id: 'guest_no_export',
        username: '受限访客',
        isShareGuest: true,
        sharePayload: {
          docId: 'doc-normal',
          permission: SharePermission.READ,
          shareToken: 'tk_no_export',
          allowExport: false,
        },
      };

      try {
        await exportService.exportDocument('doc-normal', 'markdown', guestUser);
        fail('Expected 403 Forbidden to be thrown');
      } catch (err: any) {
        expect(err).toBeInstanceOf(BusinessException);
        expect(err.getStatus()).toBe(HttpStatus.FORBIDDEN);
        expect(err.message).toBe('该受控外链已被分享人禁止本地离线导出');
      }
    });

    it('Anti-Export Iron Rule: allows export when share link has allowExport === true', async () => {
      shareDb.set('tk_allow_export', {
        id: 'share-allow-export',
        docId: 'doc-normal',
        shareToken: 'tk_allow_export',
        allowExport: true,
        permission: SharePermission.READ,
      });

      const guestUser = {
        id: 'guest_allow_export',
        username: '许可访客',
        isShareGuest: true,
        sharePayload: {
          docId: 'doc-normal',
          permission: SharePermission.READ,
          shareToken: 'tk_allow_export',
          allowExport: true,
        },
      };

      const result = await exportService.exportDocument('doc-normal', 'html', guestUser);
      expect(result.contentType).toBe('text/html; charset=utf-8');
      expect(result.filename).toBe('高可用协同架构技术白皮书.html');
      expect(result.buffer.length).toBeGreaterThan(0);
    });
  });

  // ============================================================================
  // 3. Controller 层 HTTP 头与流输出测试
  // ============================================================================
  describe('ExportController & CommentController HTTP Integration', () => {
    it('ExportController sets proper Content-Type, Content-Disposition, and sends buffer', async () => {
      const mockHeaders: Record<string, string> = {};
      let sentBuffer: any = null;

      const mockRes: any = {
        setHeader: jest.fn((k: string, v: string) => {
          mockHeaders[k.toLowerCase()] = v;
        }),
        send: jest.fn((buf: any) => {
          sentBuffer = buf;
        }),
      };

      await exportController.export('doc-normal', 'markdown', { id: 'user-viewer' }, mockRes);

      expect(mockRes.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'text/markdown; charset=utf-8',
      );
      expect(mockHeaders['content-type']).toBe('text/markdown; charset=utf-8');
      expect(mockHeaders['content-disposition']).toContain('attachment; filename=');
      expect(decodeURIComponent(mockHeaders['content-disposition'])).toContain('高可用协同架构技术白皮书.md');
      expect(() => require('node:http').validateHeaderValue('Content-Disposition', mockHeaders['content-disposition'])).not.toThrow();
      expect(sentBuffer).toBeDefined();
      expect(sentBuffer.toString('utf-8')).toContain('# 高可用协同架构技术白皮书');
    });

    it('CommentController routes comment creation, tree fetching, resolve, and deletion correctly', async () => {
      // 1. Create comment
      const c = await commentController.createComment('doc-normal', { id: 'user-editor' }, {
        content: '通过 Controller 创建评论',
      });
      expect(c.content).toBe('通过 Controller 创建评论');

      // 2. Get comments
      const list = await commentController.getCommentsByDoc('doc-normal', { id: 'user-editor' });
      expect(list.length).toBeGreaterThanOrEqual(1);

      // 3. Resolve comment
      const resolved = await commentController.resolveComment(c.id, { id: 'user-editor' }, {
        isResolved: true,
      });
      expect(resolved.isResolved).toBe(true);

      // 4. Delete comment
      const del = await commentController.deleteComment(c.id, { id: 'user-editor' });
      expect(del.success).toBe(true);
    });
  });
});
