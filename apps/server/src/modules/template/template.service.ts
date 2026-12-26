import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AuditAction,
  DocPermission,
  UserRole,
  WorkspaceTemplateDto,
} from '@syncnote/shared';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { AuditService } from '../audit/audit.service';
import {
  CreateWorkspaceTemplateRequestDto,
  UpdateWorkspaceTemplateRequestDto,
} from './dto/template.dto';

const EMPTY_DOC_AST = { type: 'doc', content: [] };

const TEMPLATE_DTO_INCLUDE = {
  creator: { select: { username: true } },
  sourceDocument: {
    select: { id: true, workspaceId: true, isDeleted: true, title: true },
  },
} satisfies Prisma.WorkspaceTemplateInclude;

type TemplateWithSource = Prisma.WorkspaceTemplateGetPayload<{
  include: typeof TEMPLATE_DTO_INCLUDE;
}>;
type ReadableSource = NonNullable<WorkspaceTemplateDto['sourceDocument']>;

function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value as any);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

@Injectable()
export class TemplateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  private getAuditRecorder(): AuditService {
    return this.auditService ?? new AuditService(this.prisma);
  }

  private async requireMembership(wsId: string, userId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: wsId },
      select: { id: true },
    });
    if (!workspace) {
      throw new NotFoundException('工作空间不存在');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: wsId,
          userId,
        },
      },
    });
    if (!membership) {
      throw new ForbiddenException('您不是该工作空间的成员');
    }
    return membership;
  }

  private canManageTemplate(role: string, templateCreatedBy: string, userId: string): boolean {
    if (role === UserRole.OWNER || role === UserRole.ADMIN) {
      return true;
    }
    return role === UserRole.EDITOR && templateCreatedBy === userId;
  }

  private async resolveReadableSource(
    template: TemplateWithSource,
    userId: string,
  ): Promise<ReadableSource | undefined> {
    const source = template.sourceDocument;
    if (!source || source.isDeleted || source.workspaceId !== template.workspaceId) return;
    // Template membership alone grants no access to the source. Check the current
    // document ACL (including inherited restrictions) before returning even its title.
    const permission = await this.permissionGuard
      .resolveEffectivePermission(source.id, { userId })
      .catch(() => DocPermission.NONE);
    if (permission === DocPermission.NONE) return;
    return { id: source.id, title: source.title };
  }

  private toDto(template: TemplateWithSource, sourceDocument?: ReadableSource): WorkspaceTemplateDto {
    return {
      id: template.id,
      workspaceId: template.workspaceId,
      title: template.title,
      description: template.description ?? '',
      category: template.category ?? '团队规范',
      icon: template.icon ?? null,
      contentAst:
        (template.contentAst as Record<string, any>) ?? { ...EMPTY_DOC_AST },
      createdBy: template.createdBy,
      creatorName: template.creator?.username ?? null,
      ...(sourceDocument ? { sourceDocument } : {}),
      createdAt: toIsoString(template.createdAt),
      updatedAt: toIsoString(template.updatedAt),
    };
  }

  /** 查询工作空间自定义模板列表（VIEWER+，按更新时间倒序）。 */
  async listTemplates(wsId: string, userId: string): Promise<WorkspaceTemplateDto[]> {
    await this.requireMembership(wsId, userId);

    const templates = await this.prisma.workspaceTemplate.findMany({
      where: { workspaceId: wsId },
      orderBy: { updatedAt: 'desc' },
      include: TEMPLATE_DTO_INCLUDE,
    });

    const bySource = new Map<string, Promise<ReadableSource | undefined>>();
    return Promise.all(templates.map(async (template) => {
      if (!template.sourceDocumentId) return this.toDto(template);
      let source = bySource.get(template.sourceDocumentId);
      if (!source) {
        source = this.resolveReadableSource(template, userId);
        bySource.set(template.sourceDocumentId, source);
      }
      return this.toDto(template, await source);
    }));
  }

  /** 创建工作空间自定义模板（EDITOR+，支持从可读文档快照内容与图标）。 */
  async createTemplate(
    wsId: string,
    userId: string,
    dto: CreateWorkspaceTemplateRequestDto,
  ): Promise<WorkspaceTemplateDto> {
    const membership = await this.requireMembership(wsId, userId);
    if (membership.role === UserRole.VIEWER) {
      throw new ForbiddenException('只读成员无权创建模板');
    }

    const title = (dto.title || '').trim();
    if (!title) {
      throw new BadRequestException('模板标题不能为空');
    }

    let contentAst: Record<string, any> = dto.contentAst ?? { ...EMPTY_DOC_AST };
    let icon: string | null = dto.icon !== undefined ? dto.icon : null;
    let sourceDocumentId: string | null = null;

    if (dto.sourceDocId) {
      const sourceDoc = await this.prisma.document.findUnique({
        where: { id: dto.sourceDocId },
      });
      if (!sourceDoc || sourceDoc.isDeleted || sourceDoc.workspaceId !== wsId) {
        throw new NotFoundException('源文档不存在或无权访问');
      }

      const permission = await this.permissionGuard.resolveEffectivePermission(
        sourceDoc,
        { userId },
      );
      if (permission === DocPermission.NONE || (permission as string) === 'NONE') {
        throw new NotFoundException('源文档不存在或无权访问');
      }

      sourceDocumentId = sourceDoc.id;
      contentAst = (sourceDoc.contentAst as Record<string, any>) ?? { ...EMPTY_DOC_AST };
      if (dto.icon === undefined) {
        icon = sourceDoc.icon ?? null;
      }
    }

    const created = await this.prisma.workspaceTemplate.create({
      data: {
        workspaceId: wsId,
        title,
        description: (dto.description ?? '').trim(),
        category: (dto.category ?? '').trim() || '团队规范',
        icon,
        contentAst,
        createdBy: userId,
        sourceDocumentId,
      },
      include: TEMPLATE_DTO_INCLUDE,
    });

    await this.getAuditRecorder()
      .recordLog({
        workspaceId: wsId,
        docId: sourceDocumentId,
        userId,
        action: AuditAction.TEMPLATE_CREATE,
        details: {
          templateId: created.id,
          title: created.title,
          category: created.category,
          ...(sourceDocumentId ? { sourceDocId: sourceDocumentId } : {}),
        },
      })
      .catch(() => {});

    return this.toDto(created, await this.resolveReadableSource(created, userId));
  }

  /** 更新工作空间自定义模板（ADMIN/OWNER 或创建该模板的 EDITOR）。 */
  async updateTemplate(
    wsId: string,
    templateId: string,
    userId: string,
    dto: UpdateWorkspaceTemplateRequestDto,
  ): Promise<WorkspaceTemplateDto> {
    const membership = await this.requireMembership(wsId, userId);

    const existing = await this.prisma.workspaceTemplate.findUnique({
      where: { id: templateId },
    });
    if (!existing || existing.workspaceId !== wsId) {
      throw new NotFoundException('模板不存在');
    }

    if (!this.canManageTemplate(membership.role, existing.createdBy, userId)) {
      throw new ForbiddenException('无权修改该模板');
    }

    const data: Record<string, any> = {};
    if (dto.title !== undefined) {
      const trimmedTitle = dto.title.trim();
      if (!trimmedTitle) {
        throw new BadRequestException('模板标题不能为空');
      }
      data.title = trimmedTitle;
    }
    if (dto.description !== undefined) {
      data.description = dto.description.trim();
    }
    if (dto.category !== undefined) {
      data.category = dto.category.trim() || '团队规范';
    }
    if (dto.icon !== undefined) {
      data.icon = dto.icon;
    }
    if (dto.contentAst !== undefined) {
      data.contentAst = dto.contentAst;
    }

    const updated = await this.prisma.workspaceTemplate.update({
      where: { id: templateId },
      data,
      include: TEMPLATE_DTO_INCLUDE,
    });

    await this.getAuditRecorder()
      .recordLog({
        workspaceId: wsId,
        userId,
        action: AuditAction.TEMPLATE_UPDATE,
        details: {
          templateId: updated.id,
          title: updated.title,
        },
      })
      .catch(() => {});

    return this.toDto(updated, await this.resolveReadableSource(updated, userId));
  }

  /** 删除工作空间自定义模板（ADMIN/OWNER 或创建该模板的 EDITOR）。 */
  async deleteTemplate(
    wsId: string,
    templateId: string,
    userId: string,
  ): Promise<{ success: boolean }> {
    const membership = await this.requireMembership(wsId, userId);

    const existing = await this.prisma.workspaceTemplate.findUnique({
      where: { id: templateId },
    });
    if (!existing || existing.workspaceId !== wsId) {
      throw new NotFoundException('模板不存在');
    }

    if (!this.canManageTemplate(membership.role, existing.createdBy, userId)) {
      throw new ForbiddenException('无权删除该模板');
    }

    await this.prisma.workspaceTemplate.delete({
      where: { id: templateId },
    });

    await this.getAuditRecorder()
      .recordLog({
        workspaceId: wsId,
        userId,
        action: AuditAction.TEMPLATE_DELETE,
        details: {
          templateId: existing.id,
          title: existing.title,
        },
      })
      .catch(() => {});

    return { success: true };
  }
}
