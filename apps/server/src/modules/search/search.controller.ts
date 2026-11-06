import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { SearchResultItem } from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SearchService } from './search.service';
import { SearchQueryRequestDto } from './dto/search-query.dto';

@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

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
