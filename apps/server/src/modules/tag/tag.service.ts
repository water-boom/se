import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DocPermission, TagDto, UserRole } from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { DocumentPermissionGuard } from '../document/document-permission.guard';
import { CreateTagRequestDto } from './dto/create-tag.dto';
import { UpdateTagRequestDto } from './dto/update-tag.dto';
import { AttachTagRequestDto } from './dto/attach-tag.dto';

@Injectable()
export class TagService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  /**
   * 1. 获取工作空间标签库 (API-25 GET /api/v1/workspaces/:wsId/tags)
   */
  async getWorkspaceTags(wsId: string, userId: string): Promise<TagDto[]> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: wsId },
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
      throw new ForbiddenException('您不是该工作空间的成员，无权访问标签库');
    }

    const tags = await this.prisma.tag.findMany({
      where: { workspaceId: wsId },
      orderBy: { createdAt: 'asc' },
    });

    return tags.map((t) => ({
      id: t.id,
      workspaceId: t.workspaceId,
      name: t.name,
      color: t.color,
      createdAt: typeof t.createdAt?.toISOString === 'function' ? t.createdAt.toISOString() : String(t.createdAt),
    }));
  }

  /**
   * 2. 新建标签 (API-26 POST /api/v1/workspaces/:wsId/tags)
   */
  async createTag(wsId: string, userId: string, dto: CreateTagRequestDto): Promise<TagDto> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: wsId },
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
    if (membership.role === UserRole.VIEWER) {
      throw new ForbiddenException('只读成员无权创建标签');
    }

    const tagName = dto.name.trim();
    if (!tagName) {
      throw new BadRequestException('标签名称不能为空');
    }

    const existing = await this.prisma.tag.findUnique({
      where: {
        workspaceId_name: {
          workspaceId: wsId,
          name: tagName,
        },
      },
    });
    if (existing) {
      throw new ConflictException('同名标签已存在');
    }

    const tag = await this.prisma.tag.create({
      data: {
        workspaceId: wsId,
        name: tagName,
        color: dto.color?.trim() || '#108ee9',
      },
    });

    return {
      id: tag.id,
      workspaceId: tag.workspaceId,
      name: tag.name,
      color: tag.color,
      createdAt: typeof tag.createdAt?.toISOString === 'function' ? tag.createdAt.toISOString() : String(tag.createdAt),
    };
  }

  /**
   * 3. 更新标签 (API-27 PATCH /api/v1/tags/:tagId)
   */
  async updateTag(tagId: string, userId: string, dto: UpdateTagRequestDto): Promise<TagDto> {
    const tag = await this.prisma.tag.findUnique({
      where: { id: tagId },
    });
    if (!tag) {
      throw new NotFoundException('标签不存在');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: tag.workspaceId,
          userId,
        },
      },
    });
    if (!membership) {
      throw new ForbiddenException('您不是该工作空间的成员');
    }
    if (membership.role === UserRole.VIEWER) {
      throw new ForbiddenException('只读成员无权修改标签');
    }

    let nextName = tag.name;
    if (dto.name !== undefined) {
      const trimmed = dto.name.trim();
      if (!trimmed) {
        throw new BadRequestException('标签名称不能为空');
      }
      if (trimmed !== tag.name) {
        const conflict = await this.prisma.tag.findUnique({
          where: {
            workspaceId_name: {
              workspaceId: tag.workspaceId,
              name: trimmed,
            },
          },
        });
        if (conflict) {
          throw new ConflictException('同名标签已存在');
        }
      }
      nextName = trimmed;
    }

    const nextColor = dto.color !== undefined ? (dto.color.trim() || '#108ee9') : tag.color;

    const updated = await this.prisma.tag.update({
      where: { id: tagId },
      data: {
        name: nextName,
        color: nextColor,
      },
    });

    return {
      id: updated.id,
      workspaceId: updated.workspaceId,
      name: updated.name,
      color: updated.color,
      createdAt: typeof updated.createdAt?.toISOString === 'function' ? updated.createdAt.toISOString() : String(updated.createdAt),
    };
  }

  /**
   * 4. 删除标签 (API-28 DELETE /api/v1/tags/:tagId)
   */
  async deleteTag(tagId: string, userId: string): Promise<{ success: boolean; tagId: string }> {
    const tag = await this.prisma.tag.findUnique({
      where: { id: tagId },
    });
    if (!tag) {
      throw new NotFoundException('标签不存在');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: tag.workspaceId,
          userId,
        },
      },
    });
    if (!membership) {
      throw new ForbiddenException('您不是该工作空间的成员');
    }
    if (membership.role === UserRole.VIEWER) {
      throw new ForbiddenException('只读成员无权删除标签');
    }

    await this.prisma.tag.delete({
      where: { id: tagId },
    });

    return { success: true, tagId };
  }

  /**
   * 5. 为文档绑定标签 (API-29 POST /api/v1/documents/:docId/tags)
   */
  async attachTag(docId: string, userId: string, dto: AttachTagRequestDto): Promise<{ success: boolean; docId: string; tagId: string }> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    const perm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档不存在或已被删除');
    }
    if (perm !== DocPermission.EDIT && perm !== DocPermission.ADMIN && perm !== DocPermission.OWNER) {
      throw new ForbiddenException('只读成员无权为文档添加标签');
    }

    const tag = await this.prisma.tag.findUnique({
      where: { id: dto.tagId },
    });
    if (!tag || tag.workspaceId !== doc.workspaceId) {
      throw new BadRequestException('标签不存在或不属于该工作空间');
    }

    const existing = await this.prisma.relDocumentTag.findUnique({
      where: {
        docId_tagId: {
          docId,
          tagId: dto.tagId,
        },
      },
    });

    if (!existing) {
      await this.prisma.relDocumentTag.create({
        data: {
          docId,
          tagId: dto.tagId,
        },
      });
    }

    return { success: true, docId, tagId: dto.tagId };
  }

  /**
   * 6. 解绑文档标签 (API-30 DELETE /api/v1/documents/:docId/tags/:tagId)
   */
  async detachTag(docId: string, tagId: string, userId: string): Promise<{ success: boolean; docId: string; tagId: string }> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    const perm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档不存在或已被删除');
    }
    if (perm !== DocPermission.EDIT && perm !== DocPermission.ADMIN && perm !== DocPermission.OWNER) {
      throw new ForbiddenException('只读成员无权解绑文档标签');
    }

    await this.prisma.relDocumentTag.deleteMany({
      where: {
        docId,
        tagId,
      },
    });

    return { success: true, docId, tagId };
  }
}
