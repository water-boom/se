import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { WorkspaceTemplateDto } from '@syncnote/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { TemplateService } from './template.service';
import {
  CreateWorkspaceTemplateRequestDto,
  UpdateWorkspaceTemplateRequestDto,
} from './dto/template.dto';

function assertWorkspaceMemberUserId(user: any): string {
  if (user?.tokenType === 'share' || user?.isShareGuest || user?.sharePayload) {
    throw new ForbiddenException('外链访客无权访问工作空间模板');
  }
  const userId = typeof user === 'string' ? user : (user?.id || user?.userId);
  if (!userId) {
    throw new ForbiddenException('未授权的模板访问请求');
  }
  return userId;
}

@Controller('api/v1/workspaces/:wsId/templates')
export class TemplateController {
  constructor(private readonly templateService: TemplateService) {}

  @Get()
  async listTemplates(
    @CurrentUser() user: any,
    @Param('wsId') wsId: string,
  ): Promise<WorkspaceTemplateDto[]> {
    const userId = assertWorkspaceMemberUserId(user);
    return this.templateService.listTemplates(wsId, userId);
  }

  @Post()
  async createTemplate(
    @CurrentUser() user: any,
    @Param('wsId') wsId: string,
    @Body() dto: CreateWorkspaceTemplateRequestDto,
  ): Promise<WorkspaceTemplateDto> {
    const userId = assertWorkspaceMemberUserId(user);
    return this.templateService.createTemplate(wsId, userId, dto);
  }

  @Patch(':templateId')
  async updateTemplate(
    @CurrentUser() user: any,
    @Param('wsId') wsId: string,
    @Param('templateId') templateId: string,
    @Body() dto: UpdateWorkspaceTemplateRequestDto,
  ): Promise<WorkspaceTemplateDto> {
    const userId = assertWorkspaceMemberUserId(user);
    return this.templateService.updateTemplate(wsId, templateId, userId, dto);
  }

  @Delete(':templateId')
  async deleteTemplate(
    @CurrentUser() user: any,
    @Param('wsId') wsId: string,
    @Param('templateId') templateId: string,
  ): Promise<{ success: boolean }> {
    const userId = assertWorkspaceMemberUserId(user);
    return this.templateService.deleteTemplate(wsId, templateId, userId);
  }
}
