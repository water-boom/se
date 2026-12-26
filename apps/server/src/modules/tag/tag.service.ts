import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { DocPermission, TagDto, UserRole } from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { DocumentPermissionGuard } from '../document/document-permission.guard';
import { SearchService } from '../search/search.service';
import {
  lockDocumentsForUpdate,
  runInTransaction,
} from '../../common';
import { CreateTagRequestDto } from './dto/create-tag.dto';
import { UpdateTagRequestDto } from './dto/update-tag.dto';
import { AttachTagRequestDto } from './dto/attach-tag.dto';

@Injectable()
export class TagService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly searchService?: SearchService,
  ) {}

  /** 查询工作空间可用标签列表。 */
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

  /** 创建新标签。 */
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

  /** 更新标签名称与样式。 */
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

    if (nextName !== tag.name && typeof (this.prisma as any).relDocumentTag?.findMany === 'function') {
      const rels = await (this.prisma as any).relDocumentTag.findMany({
        where: { tagId },
        select: { docId: true },
      });
      const affectedDocIds = Array.from(
        new Set<string>((rels || []).map((r: any) => r.docId).filter(Boolean)),
      );
      if (affectedDocIds.length > 0) {
        void this.searchService?.syncDocuments(affectedDocIds).catch(() => {});
      }
    }

    return {
      id: updated.id,
      workspaceId: updated.workspaceId,
      name: updated.name,
      color: updated.color,
      createdAt: typeof updated.createdAt?.toISOString === 'function' ? updated.createdAt.toISOString() : String(updated.createdAt),
    };
  }

  /** 删除标签并解除关联。 */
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

    const rels =
      typeof (this.prisma as any).relDocumentTag?.findMany === 'function'
        ? await (this.prisma as any).relDocumentTag.findMany({
            where: { tagId },
            select: { docId: true },
          })
        : [];
    const affectedDocIds = Array.from(
      new Set<string>((rels || []).map((r: any) => r.docId).filter(Boolean)),
    );

    if (affectedDocIds.length > 0 && typeof (this.prisma as any).document?.findMany === 'function') {
      const relatedDocs =
        (await this.prisma.document.findMany({
          where: { id: { in: affectedDocIds } },
          select: {
            id: true,
            workspaceId: true,
            parentId: true,
            treePath: true,
            isRestricted: true,
            isLocked: true,
            isDeleted: true,
            createdBy: true,
          },
        })) || [];
      if (relatedDocs.some((d: any) => d.isLocked)) {
        throw new ForbiddenException('该标签已关联定稿锁定文档，请先解除定稿锁后再删除标签');
      }
      if (membership.role !== UserRole.OWNER) {
        for (const doc of relatedDocs) {
          const perm = await this.permissionGuard.resolveEffectivePermission(
            doc,
            { userId },
            undefined,
            this.prisma,
            { includeDeleted: true },
          );
          if (perm === DocPermission.NONE || perm === DocPermission.READ) {
            throw new ForbiddenException('该标签已关联受限或只读文档，无权全局删除');
          }
        }
      }
    }

    await this.prisma.tag.delete({
      where: { id: tagId },
    });

    if (affectedDocIds.length > 0) {
      void this.searchService?.syncDocuments(affectedDocIds).catch(() => {});
    }

    return { success: true, tagId };
  }

  /** 为文档关联标签。 */
  async attachTag(docId: string, userId: string, dto: AttachTagRequestDto): Promise<{ success: boolean; docId: string; tagId: string }> {
    await runInTransaction(this.prisma, async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);

      const doc = await tx.document.findUnique({
        where: { id: docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档不存在或已被删除');
      }

      const perm = await this.permissionGuard.resolveEffectivePermission(
        doc,
        { userId },
        undefined,
        tx,
      );
      if (perm === DocPermission.NONE) {
        throw new NotFoundException('文档不存在或已被删除');
      }
      if (perm !== DocPermission.EDIT && perm !== DocPermission.ADMIN && perm !== DocPermission.OWNER) {
        throw new ForbiddenException('只读成员无权为文档添加标签');
      }
      this.permissionGuard.assertUnlocked(doc);

      const tag = await tx.tag.findUnique({
        where: { id: dto.tagId },
      });
      if (!tag || tag.workspaceId !== doc.workspaceId) {
        throw new BadRequestException('标签不存在或不属于该工作空间');
      }

      const existing = await tx.relDocumentTag.findUnique({
        where: {
          docId_tagId: {
            docId,
            tagId: dto.tagId,
          },
        },
      });

      if (!existing) {
        await tx.relDocumentTag.create({
          data: {
            docId,
            tagId: dto.tagId,
          },
        });
      }
    });

    void this.searchService?.syncDocument(docId).catch(() => {});

    return { success: true, docId, tagId: dto.tagId };
  }

  /** 解除文档标签关联。 */
  async detachTag(docId: string, tagId: string, userId: string): Promise<{ success: boolean; docId: string; tagId: string }> {
    await runInTransaction(this.prisma, async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);

      const doc = await tx.document.findUnique({
        where: { id: docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档不存在或已被删除');
      }

      const perm = await this.permissionGuard.resolveEffectivePermission(
        doc,
        { userId },
        undefined,
        tx,
      );
      if (perm === DocPermission.NONE) {
        throw new NotFoundException('文档不存在或已被删除');
      }
      if (perm !== DocPermission.EDIT && perm !== DocPermission.ADMIN && perm !== DocPermission.OWNER) {
        throw new ForbiddenException('只读成员无权解绑文档标签');
      }
      this.permissionGuard.assertUnlocked(doc);

      await tx.relDocumentTag.deleteMany({
        where: {
          docId,
          tagId,
        },
      });
    });

    void this.searchService?.syncDocument(docId).catch(() => {});

    return { success: true, docId, tagId };
  }
}
