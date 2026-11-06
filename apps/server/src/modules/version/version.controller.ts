import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CreateVersionSnapshotDto,
  DocumentVersionDetail,
  DocumentVersionSummary,
  VersionDiffResult,
} from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { VersionService } from './version.service';

@Controller('api/v1/documents/:docId/versions')
@UseGuards(JwtAuthGuard)
export class VersionController {
  constructor(private readonly versionService: VersionService) {}

  @Post()
  async createSnapshot(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateVersionSnapshotDto,
  ): Promise<DocumentVersionSummary> {
    return this.versionService.createSnapshot(docId, userId, dto);
  }

  @Get()
  async getVersions(
    @Param('docId') docId: string,
    @CurrentUser('id') userId?: string,
  ): Promise<DocumentVersionSummary[]> {
    return this.versionService.getVersions(docId, userId);
  }

  @Get('diff')
  async diffVersions(
    @Param('docId') docId: string,
    @Query('base', ParseIntPipe) baseVersion: number,
    @Query('target', ParseIntPipe) targetVersion: number,
    @CurrentUser('id') userId?: string,
  ): Promise<VersionDiffResult> {
    return this.versionService.diffVersions(docId, baseVersion, targetVersion, userId);
  }

  @Get(':vId')
  async getVersionDetail(
    @Param('docId') docId: string,
    @Param('vId') vId: string,
    @CurrentUser('id') userId?: string,
  ): Promise<DocumentVersionDetail> {
    return this.versionService.getVersionDetail(docId, vId, userId);
  }

  @Post(':vId/restore')
  async restoreVersion(
    @Param('docId') docId: string,
    @Param('vId') vId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ newVersion: number }> {
    return this.versionService.restoreVersion(docId, vId, userId);
  }
}
