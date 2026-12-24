import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuditLogDto, DocPermission, UserRole } from '@syncnote/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { WorkspaceRoleGuard } from '../workspace/workspace-role.guard';
import { RequireWorkspaceRole } from '../workspace/workspace-role.decorator';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { AuditService } from './audit.service';

@Controller('api/v1')
export class AuditController {
  constructor(
    private readonly auditService: AuditService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  @Get('workspaces/:wsId/audit-logs')
  @UseGuards(WorkspaceRoleGuard)
  @RequireWorkspaceRole(UserRole.ADMIN)
  async getAuditLogs(
    @Param('wsId') wsId: string,
    @Query('docId') docId?: string,
    @Query('action') action?: string,
    @Query('limit') limit?: number | string,
    @Query('offset') offset?: number | string,
    @Query('startAt') startAt?: string,
    @Query('endAt') endAt?: string,
    @CurrentUser('id') userId?: string,
  ): Promise<AuditLogDto[]> {
    return this.auditService.getWorkspaceAuditLogs(
      wsId,
      {
        docId,
        action,
        limit,
        offset,
        startAt,
        endAt,
      },
      userId,
    );
  }

  /** 文档级修改记录：严格隔离 VIEWER 与外链访客，仅内部 EDIT 及以上成员可见。 */
  @Get('documents/:docId/audit-logs')
  async getDocumentAuditLogs(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Req() req: any,
    @Query('limit') limit?: number | string,
    @Query('offset') offset?: number | string,
  ): Promise<AuditLogDto[]> {
    const sharePayload = req?.user?.sharePayload || req?.sharePayload;
    if (sharePayload || req?.user?.isShareGuest) {
      throw new ForbiddenException('外部访客无权查看文档修改记录');
    }
    const permission = await this.permissionGuard.resolveEffectivePermission(
      docId,
      userId ? { userId } : undefined,
    );
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (
      ![DocPermission.EDIT, DocPermission.ADMIN, DocPermission.OWNER].includes(
        permission,
      )
    ) {
      throw new ForbiddenException('只读成员无权查看文档修改记录');
    }
    return this.auditService.getDocumentAuditLogs(docId, { limit, offset });
  }
}
