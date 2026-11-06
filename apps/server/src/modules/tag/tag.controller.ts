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
import { TagDto } from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { TagService } from './tag.service';
import { CreateTagRequestDto } from './dto/create-tag.dto';
import { UpdateTagRequestDto } from './dto/update-tag.dto';
import { AttachTagRequestDto } from './dto/attach-tag.dto';

@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class TagController {
  constructor(private readonly tagService: TagService) {}

  /**
   * 获取工作空间标签库 (API-25 GET /api/v1/workspaces/:wsId/tags)
   */
  @Get('workspaces/:wsId/tags')
  async getWorkspaceTags(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
  ): Promise<TagDto[]> {
    return this.tagService.getWorkspaceTags(wsId, userId);
  }

  /**
   * 新建标签 (API-26 POST /api/v1/workspaces/:wsId/tags)
   */
  @Post('workspaces/:wsId/tags')
  async createTag(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateTagRequestDto,
  ): Promise<TagDto> {
    return this.tagService.createTag(wsId, userId, dto);
  }

  /**
   * 更新标签 (API-27 PATCH /api/v1/tags/:tagId)
   */
  @Patch('tags/:tagId')
  async updateTag(
    @Param('tagId') tagId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateTagRequestDto,
  ): Promise<TagDto> {
    return this.tagService.updateTag(tagId, userId, dto);
  }

  /**
   * 删除标签 (API-28 DELETE /api/v1/tags/:tagId)
   */
  @Delete('tags/:tagId')
  async deleteTag(
    @Param('tagId') tagId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean; tagId: string }> {
    return this.tagService.deleteTag(tagId, userId);
  }

  /**
   * 为文档绑定标签 (API-29 POST /api/v1/documents/:docId/tags)
   */
  @Post('documents/:docId/tags')
  async attachTag(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: AttachTagRequestDto,
  ): Promise<{ success: boolean; docId: string; tagId: string }> {
    return this.tagService.attachTag(docId, userId, dto);
  }

  /**
   * 解绑文档标签 (API-30 DELETE /api/v1/documents/:docId/tags/:tagId)
   */
  @Delete('documents/:docId/tags/:tagId')
  async detachTag(
    @Param('docId') docId: string,
    @Param('tagId') tagId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean; docId: string; tagId: string }> {
    return this.tagService.detachTag(docId, tagId, userId);
  }
}
