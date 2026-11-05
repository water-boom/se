import { Module } from '@nestjs/common';
import { WorkspaceController } from './workspace.controller';
import { WorkspaceService } from './workspace.service';
import { WorkspaceRoleGuard } from './workspace-role.guard';

@Module({
  controllers: [WorkspaceController],
  providers: [WorkspaceService, WorkspaceRoleGuard],
  exports: [WorkspaceService, WorkspaceRoleGuard],
})
export class WorkspaceModule {}
