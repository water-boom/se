import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsIn, IsString, Matches } from 'class-validator';
import { UserRole, WorkspaceInvitation } from '@syncnote/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequireWorkspaceRole } from './workspace-role.decorator';
import { WorkspaceRoleGuard } from './workspace-role.guard';
import { InvitationService } from './invitation.service';

class InviteRole {
  @IsIn([UserRole.VIEWER, UserRole.EDITOR])
  role: WorkspaceInvitation['role'];
}
class InviteToken {
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  token: string;
}
type Principal = { id: string; isShareGuest?: boolean };
function account(user: Principal) {
  if (!user?.id || user.isShareGuest) throw new ForbiddenException('请使用个人账号登录');
  return user.id;
}

@Controller('api/v1/workspaces')
@UseGuards(WorkspaceRoleGuard)
export class InvitationController {
  constructor(private readonly invitations: InvitationService) {}

  @Post(':wsId/invitations')
  @RequireWorkspaceRole(UserRole.ADMIN)
  issue(@Param('wsId') id: string, @CurrentUser() user: Principal, @Body() dto: InviteRole) {
    return this.invitations.issue(id, account(user), dto.role);
  }

  @Get(':wsId/invitations')
  @RequireWorkspaceRole(UserRole.ADMIN)
  list(@Param('wsId') id: string, @CurrentUser() user: Principal) {
    account(user);
    return this.invitations.list(id);
  }

  @Delete(':wsId/invitations/:id')
  @RequireWorkspaceRole(UserRole.ADMIN)
  revoke(@Param('wsId') wsId: string, @Param('id') id: string, @CurrentUser() user: Principal) {
    account(user);
    return this.invitations.revoke(wsId, id);
  }

  @Post('invitations/preview')
  preview(@CurrentUser() user: Principal, @Body() dto: InviteToken) {
    return this.invitations.resolve(dto.token, account(user), false);
  }

  @Post('invitations/accept')
  accept(@CurrentUser() user: Principal, @Body() dto: InviteToken) {
    return this.invitations.resolve(dto.token, account(user), true);
  }
}
