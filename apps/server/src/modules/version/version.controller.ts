import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  } from '@nestjs/common';
import {
  DocumentVersionDetail,
  DocumentVersionSummary,
  VersionDiffResult,
} from '@syncnote/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { VersionService } from './version.service';
import { CreateVersionSnapshotRequestDto } from './dto/create-version-snapshot.dto';

@Controller('api/v1/documents/:docId/versions')
export class VersionController {
  constructor(private readonly versionService: VersionService) {}

  @Post()
  async createSnapshot(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateVersionSnapshotRequestDto,
  ): Promise<DocumentVersionSummary> {
    return this.versionService.createSnapshot(docId, userId, dto);
  }

  @Get()
  async getVersions(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
  ): Promise<DocumentVersionSummary[]> {
    return this.versionService.getVersions(docId, userId);
  }

  @Get('diff')
  async diffVersions(
    @Param('docId') docId: string,
    @Query('base', ParseIntPipe) baseVersion: number,
    @Query('target') target: string,
    @CurrentUser('id') userId: string,
  ): Promise<VersionDiffResult> {
    if (target !== 'current' && (typeof target !== 'string' || !/^[1-9][0-9]*$/.test(target) || !Number.isSafeInteger(Number(target)))) {
      throw new BadRequestException('目标版本必须是版本号或 current');
    }
    return this.versionService.diffVersions(docId, baseVersion, target === 'current' ? target : Number(target), userId);
  }

  @Get(':vId')
  async getVersionDetail(
    @Param('docId') docId: string,
    @Param('vId') vId: string,
    @CurrentUser('id') userId: string,
  ): Promise<DocumentVersionDetail> {
    return this.versionService.getVersionDetail(docId, vId, userId);
  }

  @Post(':vId/restore')
  async restoreVersion(
    @Param('docId') docId: string,
    @Param('vId') vId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ newVersion: number; collabRevision: string }> {
    return this.versionService.restoreVersion(docId, vId, userId);
  }
}
