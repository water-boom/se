import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  DocumentDetailResponse,
  TrashItemDto,
} from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { TrashService } from './trash.service';

@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class TrashController {
  constructor(private readonly trashService: TrashService) {}

  /**
   * 页面软删除入回收站 (API-20 DELETE /api/v1/documents/:docId)
   */
  @Delete('documents/:docId')
  async softDelete(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean; docId: string }> {
    return this.trashService.softDelete(docId, userId);
  }

  /**
   * 回收站文档列表 (API-21 GET /api/v1/workspaces/:wsId/trash)
   */
  @Get('workspaces/:wsId/trash')
  async getTrashList(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
  ): Promise<TrashItemDto[]> {
    return this.trashService.getTrashList(wsId, userId);
  }

  /**
   * 回收站单文档恢复与孤儿自愈 (API-22 POST /api/v1/documents/:docId/restore)
   */
  @Post('documents/:docId/restore')
  async restore(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
  ): Promise<DocumentDetailResponse> {
    return this.trashService.restoreDocument(docId, userId);
  }

  /**
   * 彻底物理粉碎单篇文档 (API-23 DELETE /api/v1/documents/:docId/purge)
   */
  @Delete('documents/:docId/purge')
  async purge(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean; docId: string }> {
    return this.trashService.purgeDocument(docId, userId);
  }

  /**
   * 管理员一键彻底清空工作空间回收站 (API-24 DELETE /api/v1/workspaces/:wsId/trash)
   */
  @Delete('workspaces/:wsId/trash')
  async emptyTrash(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean; count: number }> {
    return this.trashService.emptyTrash(wsId, userId);
  }
}
