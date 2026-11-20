import {
  Controller,
  Get,
  Param,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { ExportService } from './export.service';

@Controller('api/v1')
@UseGuards(JwtAuthGuard, DocumentPermissionGuard)
export class ExportController {
  constructor(private readonly exportService: ExportService) {}

  /**
   * GET /api/v1/documents/:docId/export?format=markdown|html|pdf|docx (API-61)
   * 文档多格式本地离线导出
   */
  @Get('documents/:docId/export')
  async export(
    @Param('docId') docId: string,
    @Query('format') format: string = 'markdown',
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    const result = await this.exportService.exportDocument(docId, format, user);

    res.setHeader('Content-Type', result.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(result.filename).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16))}`,
    );

    res.send(result.buffer);
  }
}
