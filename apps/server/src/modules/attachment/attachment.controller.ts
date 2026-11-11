import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  AttachmentDownloadResponse,
  AttachmentDto,
  ConfirmUploadDto,
  PresignUploadDto,
  PresignUploadResponse,
  WorkspaceStorageStatsDto,
} from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AttachmentService } from './attachment.service';

@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class AttachmentController {
  constructor(private readonly attachmentService: AttachmentService) {}

  /**
   * POST /api/v1/attachments/presign-upload (API-56)
   * 申请对象存储 PUT 预签名直传 URL（含 SHA-256 秒传去重）
   */
  @Post('attachments/presign-upload')
  async presignUpload(
    @CurrentUser() user: any,
    @Body() dto: PresignUploadDto,
  ): Promise<PresignUploadResponse> {
    if (user?.isShareGuest) {
      throw new ForbiddenException('外链访客无权上传附件');
    }
    const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
    return this.attachmentService.presignUpload(userId, dto);
  }

  /**
   * POST /api/v1/attachments/confirm (API-57)
   * 客户端直传完成后确认并绑定元数据
   */
  @Post('attachments/confirm')
  async confirmUpload(
    @CurrentUser() user: any,
    @Body() dto: ConfirmUploadDto,
  ): Promise<AttachmentDto> {
    if (user?.isShareGuest) {
      throw new ForbiddenException('外链访客无权上传附件');
    }
    const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
    return this.attachmentService.confirmUpload(userId, dto);
  }

  /**
   * GET /api/v1/workspaces/:wsId/attachments/stats
   * 获取工作空间累计附件存储占用与大文件统计
   */
  @Get('workspaces/:wsId/attachments/stats')
  async getStorageStats(
    @CurrentUser() user: any,
    @Param('wsId') wsId: string,
  ): Promise<WorkspaceStorageStatsDto> {
    const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
    return this.attachmentService.getWorkspaceStorageStats(userId, wsId);
  }

  /**
   * GET /api/v1/workspaces/:wsId/attachments
   * 获取工作空间下所有附件列表
   */
  @Get('workspaces/:wsId/attachments')
  async getWorkspaceAttachments(
    @CurrentUser() user: any,
    @Param('wsId') wsId: string,
    @Query('search') search?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ): Promise<AttachmentDto[]> {
    const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
    return this.attachmentService.getWorkspaceAttachments(userId, wsId, {
      search,
      limit,
      offset,
    });
  }

  /**
   * GET /api/v1/documents/:docId/attachments (API-55)
   * 获取当前文档已挂载的附件列表
   */
  @Get('documents/:docId/attachments')
  async getAttachmentsByDoc(
    @CurrentUser() user: any,
    @Param('docId') docId: string,
  ): Promise<AttachmentDto[]> {
    const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
    return this.attachmentService.getAttachmentsByDoc(
      userId,
      docId,
      user?.sharePayload,
    );
  }

  /**
   * GET /api/v1/attachments/:attId/download (API-58)
   * 获取附件预签名安全下载地址 (GET)
   */
  @Get('attachments/:attId/download')
  async getDownloadUrl(
    @CurrentUser() user: any,
    @Param('attId') attId: string,
  ): Promise<AttachmentDownloadResponse> {
    const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
    return this.attachmentService.getDownloadUrl(
      userId,
      attId,
      user?.sharePayload,
    );
  }

  /**
   * DELETE /api/v1/attachments/:attId (API-59)
   * 删除文档关联附件
   */
  @Delete('attachments/:attId')
  async deleteAttachment(
    @CurrentUser() user: any,
    @Param('attId') attId: string,
  ): Promise<{ success: boolean }> {
    if (user?.isShareGuest) {
      throw new ForbiddenException('外链访客无权删除附件');
    }
    const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
    return this.attachmentService.deleteAttachment(userId, attId);
  }
}
