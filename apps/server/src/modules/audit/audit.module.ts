import { Module, Global } from '@nestjs/common';
import { AuditService } from './audit.service';
import { AuditController } from './audit.controller';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { WorkspaceRoleGuard } from '../workspace/workspace-role.guard';

@Global()
@Module({
  controllers: [AuditController],
  providers: [AuditService, DocumentPermissionGuard, WorkspaceRoleGuard],
  exports: [AuditService],
})
export class AuditModule {}
