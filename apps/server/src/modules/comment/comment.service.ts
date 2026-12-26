import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CommentDto,
  DocPermission,
  SharePermission,
  canResolveComment,
  isAtLeastEdit,
} from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { CreateCommentRequestDto } from './dto/create-comment.dto';
import { ResolveCommentRequestDto } from './dto/resolve-comment.dto';
import { resolveLiveShareContext, runInTransaction } from '../../common';

@Injectable()
export class CommentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  private toCommentDto(c: any, replies: CommentDto[] = []): CommentDto {
    const isGuest = !c.authorId;
    return {
      id: c.id,
      docId: c.docId,
      parentId: c.parentId,
      anchorMarkId: c.anchorMarkId,
      content: c.content,
      isResolved: c.isResolved,
      authorId: c.authorId ?? null,
      authorName: c.author?.username || c.guestName || '外链访客',
      authorAvatar: c.author?.avatarUrl || null,
      guestName: c.guestName ?? null,
      isGuest,
      replies,
      createdAt:
        c.createdAt instanceof Date ? c.createdAt.toISOString() : String(c.createdAt),
      updatedAt:
        c.updatedAt instanceof Date ? c.updatedAt.toISOString() : String(c.updatedAt),
    };
  }

  /** 发起全文评论或划词批注。匿名访客使用独立访客字段，不向 user 表伪造用户。 */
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
    const liveShare = sharePayload
      ? await resolveLiveShareContext(this.prisma, sharePayload)
      : undefined;
    if (sharePayload && !liveShare) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId && !liveShare ? { userId } : undefined,
      liveShare?.shareContext,
    );

    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    let shareId: string | null = null;
    if (user?.isShareGuest || sharePayload) {
      const sharePerm = liveShare?.shareContext?.permission;
      if (sharePerm !== SharePermission.COMMENT) {
        throw new ForbiddenException('受控外链无评论权限');
      }
      if (liveShare?.shareRecord) {
        if (
          liveShare.shareRecord.permission !== SharePermission.COMMENT ||
          (liveShare.shareRecord.expiresAt &&
            liveShare.shareRecord.expiresAt.getTime() <= Date.now())
        ) {
          throw new ForbiddenException('外链评论凭证已失效');
        }
        shareId = liveShare.shareRecord.id;
      }
    }

    if (dto.parentId) {
      const parent = await this.prisma.comment.findUnique({
        where: { id: dto.parentId },
      });
      if (!parent || parent.docId !== docId) {
        throw new NotFoundException('父级评论不存在或不属于该文档');
      }
    }

    const isAnonymousGuest = Boolean(user?.isShareGuest || !userId);
    const sanitizedGuestName =
      (dto.guestName || user?.username || '').trim().slice(0, 50) || '外链访客';

    const comment = await this.prisma.comment.create({
      data: {
        docId,
        authorId: isAnonymousGuest ? null : userId,
        guestName: isAnonymousGuest ? sanitizedGuestName : null,
        shareId,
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

    return this.toCommentDto(comment, []);
  }

  /** 获取文档全量批注与树形回复列表。 */
  async getCommentsByDoc(docId: string, user: any): Promise<CommentDto[]> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const userId = user?.id || user?.userId;
    const sharePayload = user?.sharePayload;
    const liveShare = sharePayload
      ? await resolveLiveShareContext(this.prisma, sharePayload)
      : undefined;
    if (sharePayload && !liveShare) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
      liveShare?.shareContext,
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
      commentMap.set(c.id, this.toCommentDto(c, []));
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

  /** 切换批注已解决状态。 */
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
    const liveShare = sharePayload
      ? await resolveLiveShareContext(this.prisma, sharePayload)
      : undefined;
    if (sharePayload && !liveShare) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
      liveShare?.shareContext,
    );

    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const isShareAccess = Boolean(user?.isShareGuest || sharePayload);
    const isAuthor = Boolean(userId && comment.authorId && comment.authorId === userId);
    const effectiveSharePerm = liveShare?.shareContext?.permission as
      | SharePermission
      | undefined;
    if (!canResolveComment(perm, isAuthor, isShareAccess, effectiveSharePerm)) {
      throw new ForbiddenException('仅评论作者本人或文档编辑以上协作者可切换批注解决状态');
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

    return this.toCommentDto(updated, []);
  }

  /** 删除评论并级联清理其子回复。仅限作者、文档编辑者或管理员。 */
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
    const sharePayload = user?.sharePayload;
    const liveShare = sharePayload
      ? await resolveLiveShareContext(this.prisma, sharePayload)
      : undefined;
    if (sharePayload && !liveShare) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
      liveShare?.shareContext,
    );

    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const isShareAccess = Boolean(user?.isShareGuest || user?.sharePayload);
    const isAuthor = Boolean(!isShareAccess && userId && comment.authorId && comment.authorId === userId);

    if (!isAuthor && (isShareAccess || !isAtLeastEdit(perm))) {
      throw new ForbiddenException(
        '仅限评论作者本人、文档编辑者或空间管理员可删除该评论',
      );
    }

    await runInTransaction(this.prisma, async (tx) => {
      const getDescendants = async (parentIds: string[]): Promise<string[]> => {
        const children = await tx.comment.findMany({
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
        await tx.comment.deleteMany({
          where: { id: { in: descendantIds } },
        });
      }
      await tx.comment.delete({
        where: { id: cId },
      });
    });

    return { success: true };
  }
}
