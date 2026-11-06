import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DocPermission, FavoriteItemDto, UserRole } from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { LexoRankService } from '../tree/lexorank.service';
import { DocumentPermissionGuard } from '../document/document-permission.guard';
import { ReorderFavoritesRequestDto } from './dto/reorder-favorites.dto';

@Injectable()
export class FavoriteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lexoRankService: LexoRankService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  /**
   * 1. 获取当前用户在当前空间的收藏列表 (API-31 GET /api/v1/workspaces/:wsId/favorites)
   * 按 rank ASC 排序。
   */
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
            title: true,
            workspaceId: true,
            treePath: true,
            isRestricted: true,
            isDeleted: true,
          },
        },
      },
      orderBy: {
        rank: 'asc',
      },
    });

    if (membership.role === UserRole.OWNER) {
      return favorites.map((fav) => ({
        id: fav.id,
        docId: fav.docId,
        docTitle: fav.document?.title || '无标题',
        rank: fav.rank,
        createdAt: typeof fav.createdAt?.toISOString === 'function' ? fav.createdAt.toISOString() : String(fav.createdAt),
      }));
    }

    const visibleFavorites: FavoriteItemDto[] = [];
    for (const fav of favorites) {
      if (!fav.document) continue;
      const perm = await this.permissionGuard.resolveEffectivePermission(
        fav.document,
        { userId },
      );
      if (perm !== DocPermission.NONE) {
        visibleFavorites.push({
          id: fav.id,
          docId: fav.docId,
          docTitle: fav.document.title || '无标题',
          rank: fav.rank,
          createdAt: typeof fav.createdAt?.toISOString === 'function' ? fav.createdAt.toISOString() : String(fav.createdAt),
        });
      }
    }

    return visibleFavorites;
  }

  /**
   * 2. 收藏文档 (API-32 POST /api/v1/documents/:docId/favorite)
   * 初始 Base-36 rank，防重复收藏。
   */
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

    const existing = await this.prisma.userFavorite.findUnique({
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

    const lastFav = await this.prisma.userFavorite.findFirst({
      where: {
        userId,
        workspaceId: doc.workspaceId,
      },
      orderBy: [
        { rank: 'desc' },
        { createdAt: 'desc' },
      ],
    });

    const rank = this.lexoRankService.generateBetween(lastFav?.rank, undefined);

    const created = await this.prisma.userFavorite.create({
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

    return {
      id: created.id,
      docId: created.docId,
      docTitle: created.document?.title || doc.title,
      rank: created.rank,
      createdAt: typeof created.createdAt?.toISOString === 'function' ? created.createdAt.toISOString() : String(created.createdAt),
    };
  }

  /**
   * 3. 取消收藏 (API-33 DELETE /api/v1/documents/:docId/favorite)
   */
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

  /**
   * 4. 更新收藏夹内拖拽排序 (API-34 PATCH /api/v1/workspaces/:wsId/favorites/reorder)
   */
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
