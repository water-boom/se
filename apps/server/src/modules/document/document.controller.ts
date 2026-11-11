import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  DocumentDetailResponse,
  DocumentTreeNode,
} from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { DocumentService } from './document.service';
import { CreateDocumentRequestDto } from './dto/create-document.dto';
import { UpdateDocumentTitleRequestDto } from './dto/update-document-title.dto';
import { UpdateDocumentMetaRequestDto } from './dto/update-document-meta.dto';
import { MoveDocumentRequestDto } from './dto/move-document.dto';

@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class DocumentController {
  constructor(private readonly documentService: DocumentService) {}

  @Post('documents')
  async create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateDocumentRequestDto,
  ): Promise<DocumentDetailResponse> {
    return this.documentService.create(userId, dto);
  }

  @Get('workspaces/:wsId/tree')
  async getTree(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
  ): Promise<DocumentTreeNode[]> {
    return this.documentService.getWorkspaceTree(wsId, userId);
  }

  @Get('documents/:docId')
  async findOne(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Req() req: any,
  ): Promise<DocumentDetailResponse> {
    const sharePayload = req?.user?.sharePayload || req?.sharePayload;
    return this.documentService.findById(docId, userId, sharePayload);
  }

  @Patch('documents/:docId/title')
  async updateTitle(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateDocumentTitleRequestDto,
  ): Promise<DocumentDetailResponse> {
    return this.documentService.updateTitle(docId, userId, dto);
  }

  @Patch('documents/:docId/meta')
  async updateMeta(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Req() req: any,
    @Body() dto: UpdateDocumentMetaRequestDto,
  ): Promise<DocumentDetailResponse> {
    const sharePayload = req?.user?.sharePayload || req?.sharePayload;
    return this.documentService.updateDocumentMeta(docId, userId, dto, sharePayload);
  }

  @Patch('documents/:docId/move')
  async move(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: MoveDocumentRequestDto,
  ): Promise<DocumentDetailResponse> {
    return this.documentService.move(docId, userId, dto);
  }

  @Get('documents/:docId/acls')
  async getAcls(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ isRestricted: boolean; whitelist: any[] }> {
    return this.documentService.getAcls(docId, userId);
  }

  @Post('documents/:docId/acls')
  async setAcls(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: any,
  ): Promise<{ isRestricted: boolean; whitelist: any[] }> {
    return this.documentService.setAcls(docId, userId, dto);
  }
}
