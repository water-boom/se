import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DocPermission, FavoriteItemDto } from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { LexoRankService } from '../tree/lexorank.service';
import { DocumentPermissionGuard } from '../document/document-permission.guard';
import { ReorderFavoritesRequestDto } from './dto/reorder-favorites.dto';
import { lockWorkspaceForUpdate, runInTransaction } from '../../common';

@Injectable()
export class FavoriteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lexoRankService: LexoRankService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  /** 查询用户在工作空间内的收藏列表，按 rank 排序并过滤无权访问的受限文档。 */
  async getFavorites(wsId: string, userId: string): Promise<FavoriteItemDto[]> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: wsId },
    });
    if (!workspace) {
      throw new NotFoundException('工作空间不存在');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: wsId,
          userId,
        },
      },
    });
    if (!membership) {
      throw new ForbiddenException('您不是该工作空间的成员');
    }

    const favorites = await this.prisma.userFavorite.findMany({
      where: {
        userId,
        workspaceId: wsId,
        document: {
          isDeleted: false,
        },
      },
      include: {
        document: {
          select: {
            id: true,
            workspaceId: true,
            parentId: true,
            treePath: true,
            isDeleted: true,
            isRestricted: true,
            createdBy: true,
            title: true,
          },
        },
      },
      orderBy: {
        rank: 'asc',
      },
    });

    const visible: FavoriteItemDto[] = [];
    for (const fav of favorites) {
      const targetDoc =
        fav.document && 'workspaceId' in fav.document && fav.document.workspaceId
          ? fav.document
          : fav.docId;
      const perm = await this.permissionGuard.resolveEffectivePermission(targetDoc, { userId });
      if (perm === DocPermission.NONE) {
        continue;
      }
      visible.push({
        id: fav.id,
        docId: fav.docId,
        docTitle: fav.document?.title || '无标题',
        rank: fav.rank,
        createdAt:
          typeof fav.createdAt?.toISOString === 'function'
            ? fav.createdAt.toISOString()
            : String(fav.createdAt),
      });
    }

    return visible;
  }

  /** 收藏文档并分配排序权重（事务加锁防并发重复 Rank）。 */
  async addFavorite(docId: string, userId: string): Promise<FavoriteItemDto> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    const perm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    const created = await runInTransaction(this.prisma, async (tx) => {
      await lockWorkspaceForUpdate(tx, doc.workspaceId);

      const existing = await tx.userFavorite.findUnique({
        where: {
          userId_docId: {
            userId,
            docId,
          },
        },
      });
      if (existing) {
        throw new ConflictException('该文档已在收藏夹中');
      }

      const lastFav = await tx.userFavorite.findFirst({
        where: {
          userId,
          workspaceId: doc.workspaceId,
        },
        orderBy: [{ rank: 'desc' }, { createdAt: 'desc' }],
      });

      const rank = this.lexoRankService.generateBetween(lastFav?.rank, undefined);

      return tx.userFavorite.create({
        data: {
          userId,
          workspaceId: doc.workspaceId,
          docId,
          rank,
        },
        include: {
          document: {
            select: {
              id: true,
              title: true,
            },
          },
        },
      });
    });

    return {
      id: created.id,
      docId: created.docId,
      docTitle: created.document?.title || doc.title,
      rank: created.rank,
      createdAt:
        typeof created.createdAt?.toISOString === 'function'
          ? created.createdAt.toISOString()
          : String(created.createdAt),
    };
  }

  /** 取消收藏文档。 */
  async removeFavorite(docId: string, userId: string): Promise<{ success: boolean; docId: string }> {
    const fav = await this.prisma.userFavorite.findUnique({
      where: {
        userId_docId: {
          userId,
          docId,
        },
      },
    });
    if (!fav) {
      throw new NotFoundException('未找到该文档的收藏记录');
    }

    await this.prisma.userFavorite.delete({
      where: {
        id: fav.id,
      },
    });

    return { success: true, docId };
  }

  /** 更新收藏夹内文档排序权重。 */
  async reorderFavorites(
    wsId: string,
    userId: string,
    dto: ReorderFavoritesRequestDto,
  ): Promise<FavoriteItemDto> {
    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: wsId,
          userId,
        },
      },
    });
    if (!membership) {
      throw new ForbiddenException('您不是该工作空间的成员');
    }

    const fav = await this.prisma.userFavorite.findUnique({
      where: { id: dto.favoriteId },
      include: {
        document: {
          select: {
            id: true,
            title: true,
          },
        },
      },
    });
    if (!fav || fav.userId !== userId || fav.workspaceId !== wsId) {
      throw new NotFoundException('收藏记录不存在');
    }

    const newRank = this.lexoRankService.generateBetween(dto.prevRank, dto.nextRank);

    const updated = await this.prisma.userFavorite.update({
      where: { id: fav.id },
      data: {
        rank: newRank,
      },
      include: {
        document: {
          select: {
            id: true,
            title: true,
          },
        },
      },
    });

    return {
      id: updated.id,
      docId: updated.docId,
      docTitle: updated.document?.title || '无标题',
      rank: updated.rank,
      createdAt: typeof updated.createdAt?.toISOString === 'function' ? updated.createdAt.toISOString() : String(updated.createdAt),
    };
  }
}
