import { InvitationController } from './invitation.controller';
import { InvitationService } from './invitation.service';
import { Module } from '@nestjs/common';
import { AttachmentModule } from '../attachment/attachment.module';
import { SearchModule } from '../search/search.module';
import { WorkspaceController } from './workspace.controller';
import { WorkspaceService } from './workspace.service';
import { WorkspaceRoleGuard } from './workspace-role.guard';

@Module({
  imports: [AttachmentModule, SearchModule],
  controllers: [WorkspaceController, InvitationController],
  providers: [InvitationService, WorkspaceService, WorkspaceRoleGuard],
  exports: [WorkspaceService, WorkspaceRoleGuard],
})
export class WorkspaceModule {}
