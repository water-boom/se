import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Readable } from 'stream';
import {
  AttachmentDownloadResponse,
  AttachmentDto,
  PresignUploadResponse,
  WorkspaceStorageStatsDto,
} from '@syncnote/shared';
import { Public } from '../auth/public.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { AttachmentService } from './attachment.service';
import { ConfirmUploadRequestDto, PresignUploadRequestDto } from './dto/upload.dto';
import { WorkspaceAttachmentQueryRequestDto } from './dto/workspace-attachment-query.dto';

@Controller('api/v1')
export class AttachmentController {
  constructor(private readonly attachmentService: AttachmentService) {}

  /**
   * POST /api/v1/attachments/presign-upload (API-56)
   * 申请对象存储 PUT 预签名直传 URL（含 SHA-256 秒传去重）
   */
  @Post('attachments/presign-upload')
  async presignUpload(
    @CurrentUser() user: any,
    @Body() dto: PresignUploadRequestDto,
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
    @Body() dto: ConfirmUploadRequestDto,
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
    if (user?.isShareGuest || user?.tokenType === 'share' || user?.sharePayload) {
      throw new ForbiddenException('外链访客无权查看存储统计');
    }
    const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
    return this.attachmentService.getWorkspaceStorageStats(userId, wsId);
  }

  /**
   * GET /api/v1/workspaces/:wsId/attachments
   * 获取工作空间下所有附件列表（支持关键词、分类、作用域、上传者过滤与分页）
   */
  @Get('workspaces/:wsId/attachments')
  async getWorkspaceAttachments(
    @CurrentUser() user: any,
    @Param('wsId') wsId: string,
    @Query('search') searchOrQuery?: string | WorkspaceAttachmentQueryRequestDto,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
    @Query() query?: WorkspaceAttachmentQueryRequestDto,
  ): Promise<AttachmentDto[]> {
    if (user?.isShareGuest || user?.tokenType === 'share' || user?.sharePayload) {
      throw new ForbiddenException('外链访客无权访问工作空间文件列表');
    }
    const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
    const normalizedQuery: WorkspaceAttachmentQueryRequestDto =
      typeof searchOrQuery === 'object' && searchOrQuery !== null
        ? searchOrQuery
        : {
            ...(query || {}),
            ...(typeof searchOrQuery === 'string' && searchOrQuery
              ? { search: searchOrQuery }
              : {}),
            ...(limit !== undefined ? { limit } : {}),
            ...(offset !== undefined ? { offset } : {}),
          };
    return this.attachmentService.getWorkspaceAttachments(
      userId,
      wsId,
      normalizedQuery,
    );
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
   * PUT /api/v1/attachments/:attId/content?ticket=...
   * 同源代理流式上传二进制内容（带短期签名票据校验）
   */
  @Put('attachments/:attId/content')
  @Public()
  @HttpCode(HttpStatus.OK)
  async uploadContent(
    @Param('attId') attId: string,
    @Query('ticket') ticket: string,
    @Req() req: Request,
  ): Promise<AttachmentDto> {
    const rawLength = req.headers?.['content-length'];
    const headerStr = Array.isArray(rawLength) ? rawLength[0] : rawLength;
    const sourceStream = Buffer.isBuffer((req as any).body)
      ? Readable.from((req as any).body)
      : req;
    return this.attachmentService.uploadContentByTicket(attId, ticket, sourceStream, headerStr);
  }

  /**
   * GET /api/v1/attachments/:attId/content?ticket=...
   * 同源代理安全读取附件内容（带防 XSS 响应头）
   */
  @Get('attachments/:attId/content')
  @Public()
  async getContent(
    @Param('attId') attId: string,
    @Query('ticket') ticket: string,
    @Headers('range') range: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const result = await this.attachmentService.streamContentByTicket(
      attId,
      ticket,
      range,
    );
    const asciiFallback = result.filename.replace(/[^\x20-\x7e]|["\\]/g, '_') || 'attachment';
    const encodedUtf8 = encodeURIComponent(result.filename).replace(
      /['()*]/g,
      (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase(),
    );
    res.status(result.statusCode);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', String(result.contentLength));
    res.setHeader('Accept-Ranges', result.acceptRanges);
    if (result.contentRange) {
      res.setHeader('Content-Range', result.contentRange);
    }
    res.setHeader(
      'Content-Disposition',
      `${result.disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Cache-Control', 'private, max-age=300');
    if (result.etag) {
      res.setHeader('ETag', result.etag);
    }
    return new StreamableFile(result.stream);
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
