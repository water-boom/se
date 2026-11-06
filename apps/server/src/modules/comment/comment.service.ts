import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CommentDto, DocPermission } from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { CreateCommentRequestDto } from './dto/create-comment.dto';
import { ResolveCommentRequestDto } from './dto/resolve-comment.dto';

@Injectable()
export class CommentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  /**
   * API-44: POST /api/v1/documents/:docId/comments
   * 发起全文评论或划词批注
   */
  async createComment(
    docId: string,
    user: any,
    dto: CreateCommentRequestDto,
  ): Promise<CommentDto> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const userId = user?.id || user?.userId;
    const sharePayload = user?.sharePayload;

    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
      sharePayload,
    );

    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    // 若通过受控外链访问，必须具备 COMMENT 或 EDIT 权限
    if (user?.isShareGuest || sharePayload) {
      const sharePerm = sharePayload?.permission;
      if (sharePerm !== 'COMMENT' && sharePerm !== 'EDIT') {
        throw new ForbiddenException('受控外链无评论权限');
      }
    }

    // 若提供 parentId，校验父级评论存在且属于同一文档
    if (dto.parentId) {
      const parent = await this.prisma.comment.findUnique({
        where: { id: dto.parentId },
      });
      if (!parent || parent.docId !== docId) {
        throw new NotFoundException('父级评论不存在或不属于该文档');
      }
    }

    // 针对匿名外链访客，确保 user 表中存在对应记录以满足外键约束
    const authorId = (userId || `guest_${sharePayload?.shareToken || 'anon'}`).slice(0, 36);
    if (user?.isShareGuest || !userId) {
      const guestEmail = `guest_${authorId.replace(/[^a-zA-Z0-9_-]/g, '')}@syncnote.share`;
      await this.prisma.user.upsert({
        where: { id: authorId },
        update: {},
        create: {
          id: authorId,
          email: guestEmail,
          username: user?.username || '外链访客',
          passwordHash: 'GUEST_NO_PASSWORD',
        },
      });
    }

    const comment = await this.prisma.comment.create({
      data: {
        docId,
        authorId,
        content: dto.content,
        parentId: dto.parentId || null,
        anchorMarkId: dto.anchorMarkId || null,
      },
      include: {
        author: {
          select: { id: true, username: true, avatarUrl: true },
        },
      },
    });

    return {
      id: comment.id,
      docId: comment.docId,
      parentId: comment.parentId,
      anchorMarkId: comment.anchorMarkId,
      content: comment.content,
      isResolved: comment.isResolved,
      authorId: comment.authorId,
      authorName: comment.author?.username || '未知用户',
      authorAvatar: comment.author?.avatarUrl || null,
      replies: [],
      createdAt: comment.createdAt.toISOString(),
      updatedAt: comment.updatedAt.toISOString(),
    };
  }

  /**
   * API-45: GET /api/v1/documents/:docId/comments
   * 获取文档全量批注与楼中楼回复树
   */
  async getCommentsByDoc(docId: string, user: any): Promise<CommentDto[]> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const userId = user?.id || user?.userId;
    const sharePayload = user?.sharePayload;

    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
      sharePayload,
    );

    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const comments = await this.prisma.comment.findMany({
      where: { docId },
      include: {
        author: {
          select: { id: true, username: true, avatarUrl: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const commentMap = new Map<string, CommentDto>();
    const roots: CommentDto[] = [];

    for (const c of comments) {
      commentMap.set(c.id, {
        id: c.id,
        docId: c.docId,
        parentId: c.parentId,
        anchorMarkId: c.anchorMarkId,
        content: c.content,
        isResolved: c.isResolved,
        authorId: c.authorId,
        authorName: c.author?.username || '未知用户',
        authorAvatar: c.author?.avatarUrl || null,
        replies: [],
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      });
    }

    for (const c of comments) {
      const item = commentMap.get(c.id)!;
      if (c.parentId && commentMap.has(c.parentId)) {
        commentMap.get(c.parentId)!.replies!.push(item);
      } else {
        roots.push(item);
      }
    }

    return roots;
  }

  /**
   * API-46: PATCH /api/v1/comments/:cId/resolve
   * 切换批注已解决状态
   */
  async resolveComment(
    cId: string,
    user: any,
    dto?: ResolveCommentRequestDto,
  ): Promise<CommentDto> {
    const comment = await this.prisma.comment.findUnique({
      where: { id: cId },
      include: {
        author: {
          select: { id: true, username: true, avatarUrl: true },
        },
      },
    });

    if (!comment) {
      throw new NotFoundException('评论记录不存在');
    }

    const doc = await this.prisma.document.findUnique({
      where: { id: comment.docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const userId = user?.id || user?.userId;
    const sharePayload = user?.sharePayload;

    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
      sharePayload,
    );

    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    // 若通过受控外链访问，必须具备 COMMENT 或 EDIT 权限
    if (user?.isShareGuest || sharePayload) {
      const sharePerm = sharePayload?.permission;
      if (sharePerm !== 'COMMENT' && sharePerm !== 'EDIT') {
        throw new ForbiddenException('受控外链无评论权限');
      }
    }

    const nextResolved =
      dto?.isResolved !== undefined ? Boolean(dto.isResolved) : !comment.isResolved;

    const updated = await this.prisma.comment.update({
      where: { id: cId },
      data: { isResolved: nextResolved },
      include: {
        author: {
          select: { id: true, username: true, avatarUrl: true },
        },
      },
    });

    return {
      id: updated.id,
      docId: updated.docId,
      parentId: updated.parentId,
      anchorMarkId: updated.anchorMarkId,
      content: updated.content,
      isResolved: updated.isResolved,
      authorId: updated.authorId,
      authorName: updated.author?.username || '未知用户',
      authorAvatar: updated.author?.avatarUrl || null,
      replies: [],
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  /**
   * API-47: DELETE /api/v1/comments/:cId
   * 删除评论（仅限评论作者本人、文档编辑者或空间管理员可删除；级联清理其子回复）
   */
  async deleteComment(cId: string, user: any): Promise<{ success: boolean }> {
    const comment = await this.prisma.comment.findUnique({
      where: { id: cId },
    });

    if (!comment) {
      throw new NotFoundException('评论记录不存在');
    }

    const doc = await this.prisma.document.findUnique({
      where: { id: comment.docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const userId = user?.id || user?.userId;
    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
      user?.sharePayload,
    );

    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const isAuthor = Boolean(userId && comment.authorId === userId);

    if (!isAuthor) {
      const canDelete =
        perm === DocPermission.EDIT ||
        perm === DocPermission.ADMIN ||
        perm === DocPermission.OWNER;

      if (!canDelete) {
        throw new ForbiddenException(
          '仅限评论作者本人、文档编辑者或空间管理员可删除该评论',
        );
      }
    }

    // 递归收集所有子孙回复并级联清理
    const getDescendants = async (parentIds: string[]): Promise<string[]> => {
      const children = await this.prisma.comment.findMany({
        where: { parentId: { in: parentIds } },
        select: { id: true },
      });
      if (!children || children.length === 0) return [];
      const childIds = children.map((c: any) => c.id);
      const grandChildIds = await getDescendants(childIds);
      return [...childIds, ...grandChildIds];
    };

    const descendantIds = await getDescendants([cId]);
    if (descendantIds.length > 0) {
      await this.prisma.comment.deleteMany({
        where: { id: { in: descendantIds } },
      });
    }
    await this.prisma.comment.delete({
      where: { id: cId },
    });

    return { success: true };
  }
}
