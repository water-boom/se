import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { UserRole, WorkspaceMemberDto, WorkspaceSummary } from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { WorkspaceService } from './workspace.service';
import { CreateWorkspaceRequestDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceRequestDto } from './dto/update-workspace.dto';
import { AddMemberRequestDto } from './dto/add-member.dto';
import { UpdateMemberRoleRequestDto } from './dto/update-member-role.dto';
import { TransferWorkspaceOwnerRequestDto } from './dto/transfer-owner.dto';
import { WorkspaceRoleGuard } from './workspace-role.guard';
import { RequireWorkspaceRole } from './workspace-role.decorator';

@Controller('api/v1/workspaces')
@UseGuards(JwtAuthGuard, WorkspaceRoleGuard)
export class WorkspaceController {
  constructor(private readonly workspaceService: WorkspaceService) {}

  @Post()
  async create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateWorkspaceRequestDto,
  ): Promise<WorkspaceSummary> {
    return this.workspaceService.create(userId, dto);
  }

  @Get()
  async findAll(@CurrentUser('id') userId: string): Promise<WorkspaceSummary[]> {
    return this.workspaceService.findAllForUser(userId);
  }

  @Get(':wsId')
  async findOne(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
  ): Promise<WorkspaceSummary> {
    return this.workspaceService.findById(wsId, userId);
  }

  @Patch(':wsId')
  async update(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateWorkspaceRequestDto,
  ): Promise<WorkspaceSummary> {
    return this.workspaceService.update(wsId, userId, dto);
  }

  @Delete(':wsId')
  @HttpCode(HttpStatus.OK)
  async delete(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean }> {
    return this.workspaceService.delete(wsId, userId);
  }

  @Post(':wsId/members')
  @RequireWorkspaceRole(UserRole.ADMIN)
  async addMember(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: AddMemberRequestDto,
  ): Promise<WorkspaceMemberDto> {
    return this.workspaceService.addMember(wsId, userId, dto);
  }

  @Get(':wsId/members')
  @RequireWorkspaceRole(UserRole.VIEWER)
  async listMembers(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
  ): Promise<WorkspaceMemberDto[]> {
    return this.workspaceService.listMembers(wsId, userId);
  }

  @Patch(':wsId/members/:mId')
  @RequireWorkspaceRole(UserRole.ADMIN)
  async updateMemberRole(
    @Param('wsId') wsId: string,
    @Param('mId') memberId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateMemberRoleRequestDto,
  ): Promise<WorkspaceMemberDto> {
    return this.workspaceService.updateMemberRole(wsId, userId, memberId, dto);
  }

  @Delete(':wsId/members/:mId')
  @RequireWorkspaceRole(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  async removeMember(
    @Param('wsId') wsId: string,
    @Param('mId') memberId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean }> {
    return this.workspaceService.removeMember(wsId, userId, memberId);
  }

  @Post(':wsId/transfer-owner')
  @RequireWorkspaceRole(UserRole.OWNER)
  @HttpCode(HttpStatus.OK)
  async transferOwner(
    @Param('wsId') wsId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: TransferWorkspaceOwnerRequestDto,
  ): Promise<{ success: boolean; newOwnerId: string }> {
    return this.workspaceService.transferOwner(wsId, userId, dto.targetUserId);
  }
}
