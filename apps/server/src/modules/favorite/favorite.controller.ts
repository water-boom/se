import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { FavoriteItemDto } from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { FavoriteService } from './favorite.service';
import { ReorderFavoritesRequestDto } from './dto/reorder-favorites.dto';

@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class FavoriteController {
  constructor(private readonly favoriteService: FavoriteService) {}

  /**
   * 获取当前用户在当前空间的收藏列表 (API-31 GET /api/v1/workspaces/:wsId/favorites)
   */
  @Get('workspaces/:wsId/favorites')
  async getFavorites(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
  ): Promise<FavoriteItemDto[]> {
    return this.favoriteService.getFavorites(wsId, userId);
  }

  /**
   * 收藏文档 (API-32 POST /api/v1/documents/:docId/favorite)
   */
  @Post('documents/:docId/favorite')
  async addFavorite(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
  ): Promise<FavoriteItemDto> {
    return this.favoriteService.addFavorite(docId, userId);
  }

  /**
   * 取消收藏 (API-33 DELETE /api/v1/documents/:docId/favorite)
   */
  @Delete('documents/:docId/favorite')
  async removeFavorite(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean; docId: string }> {
    return this.favoriteService.removeFavorite(docId, userId);
  }

  /**
   * 更新收藏夹内拖拽排序 (API-34 PATCH /api/v1/workspaces/:wsId/favorites/reorder)
   */
  @Patch('workspaces/:wsId/favorites/reorder')
  async reorderFavorites(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: ReorderFavoritesRequestDto,
  ): Promise<FavoriteItemDto> {
    return this.favoriteService.reorderFavorites(wsId, userId, dto);
  }
}
