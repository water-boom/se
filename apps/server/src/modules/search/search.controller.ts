import { Controller, ForbiddenException, Get, Param, Query } from '@nestjs/common';
import { SearchResultItem } from '@syncnote/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { SearchService } from './search.service';
import { SearchQueryRequestDto } from './dto/search-query.dto';

@Controller('api/v1')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  /**
   * 跨工作空间全文与多维过滤检索接口 (GET /api/v1/search)
   */
  @Get('search')
  async searchAllWorkspaces(
    @CurrentUser() user: any,
    @Query() query: SearchQueryRequestDto,
  ): Promise<SearchResultItem[]> {
    if (user?.tokenType === 'share' || user?.isShareGuest || user?.sharePayload) {
      throw new ForbiddenException('外链访客无权使用跨空间搜索');
    }
    const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
    if (!userId) {
      throw new ForbiddenException('未授权的检索请求');
    }
    return this.searchService.searchAcrossWorkspaces(userId, query);
  }

  /**
   * 全文分词检索接口 (API-60 GET /api/v1/workspaces/:wsId/search)
   */
  @Get('workspaces/:wsId/search')
  async search(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
    @Query() query: SearchQueryRequestDto,
  ): Promise<SearchResultItem[]> {
    return this.searchService.search(wsId, userId, query);
  }
}
