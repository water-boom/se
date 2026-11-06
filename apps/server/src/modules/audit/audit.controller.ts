import {
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuditLogDto, UserRole } from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WorkspaceRoleGuard } from '../workspace/workspace-role.guard';
import { RequireWorkspaceRole } from '../workspace/workspace-role.decorator';
import { AuditService } from './audit.service';

@Controller('api/v1/workspaces/:wsId/audit-logs')
@UseGuards(JwtAuthGuard, WorkspaceRoleGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequireWorkspaceRole(UserRole.VIEWER)
  async getAuditLogs(
    @Param('wsId') wsId: string,
    @Query('docId') docId?: string,
    @Query('action') action?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ): Promise<AuditLogDto[]> {
    return this.auditService.getWorkspaceAuditLogs(wsId, {
      docId,
      action,
      limit,
      offset,
    });
  }
}
