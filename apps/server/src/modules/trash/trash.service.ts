import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AuditAction,
  DocPermission,
  DocumentDetailResponse,
  TrashItemDto,
  UserRole,
} from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { LexoRankService } from '../tree/lexorank.service';
import { DocumentPermissionGuard } from '../document/document-permission.guard';
import { publicDocumentAst } from '../../common/public-document-ast';
import { SearchService } from '../search/search.service';
import { AttachmentService } from '../attachment/attachment.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class TrashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lexoRankService: LexoRankService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly searchService?: SearchService,
    @Optional() private readonly attachmentService?: AttachmentService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  /**
   * 将文档及其整棵子树软删除。任一子节点处于他人加锁状态时抛 403。
   */
  async softDelete(docId: string, userId: string): Promise<{ success: boolean; docId: string }> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    const effectivePermission = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (effectivePermission === DocPermission.NONE) {
      throw new NotFoundException('文档不存在或已被删除');
    }
    if (effectivePermission === DocPermission.READ) {
      throw new ForbiddenException('只读权限无法删除文档');
    }

    const normalizedTreePath = doc.treePath && doc.treePath.endsWith('/') ? doc.treePath : `${doc.treePath}/`;

    this.permissionGuard.assertUnlocked(doc);

    // 检查子树是否存在定稿锁定文档
    const treeDocs = await this.prisma.document.findMany({
      where: {
        workspaceId: doc.workspaceId,
        treePath: {
          startsWith: normalizedTreePath,
        },
        isDeleted: false,
      },
      select: {
        id: true,
        isLocked: true,
        lockedBy: true,
      },
    });

    if (treeDocs.some((d) => d.isLocked)) {
      throw new ForbiddenException('当前文档或其子树内存在定稿锁定状态的页面，请先解锁再删除');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.document.updateMany({
        where: {
          workspaceId: doc.workspaceId,
          treePath: {
            startsWith: normalizedTreePath,
          },
          isDeleted: false,
        },
        data: {
          isDeleted: true,
          isLocked: false,
          lockedBy: null,
        },
      });
    });

    this.searchService?.syncDocuments(treeDocs.map((d) => d.id)).catch(() => {});

    return { success: true, docId };
  }

  /**
   * 查询当前工作空间中所有软删除页面，按更新时间倒序排列。
   */
  async getTrashList(wsId: string, userId: string): Promise<TrashItemDto[]> {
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
      throw new ForbiddenException('您不是该工作空间的成员，无权访问回收站');
    }

    const docs = await this.prisma.document.findMany({
      where: {
        workspaceId: wsId,
        isDeleted: true,
      },
      orderBy: [
        { updatedAt: 'desc' },
        { createdAt: 'desc' },
      ],
    });

    return docs.map((d) => ({
      id: d.id,
      workspaceId: d.workspaceId,
      parentId: d.parentId,
      treePath: d.treePath,
      rank: d.rank,
      title: d.title,
      isDeleted: d.isDeleted,
      createdAt: typeof d.createdAt?.toISOString === 'function' ? d.createdAt.toISOString() : String(d.createdAt),
      updatedAt: typeof d.updatedAt?.toISOString === 'function' ? d.updatedAt.toISOString() : String(d.updatedAt),
    }));
  }

  /**
   * 恢复软删除文档及其子树。若原父级已删除或仍在回收站中，自动将文档移至根目录。
   */
  async restoreDocument(docId: string, userId: string): Promise<DocumentDetailResponse> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc) {
      throw new NotFoundException('文档不存在');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: doc.workspaceId,
          userId,
        },
      },
    });
    if (!membership) {
      throw new ForbiddenException('您不是该工作空间的成员，无权恢复文档');
    }
    if (membership.role === UserRole.VIEWER) {
      throw new ForbiddenException('只读成员无权恢复文档');
    }

    if (!doc.isDeleted) {
      const perm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
      return this.mapToDetailResponse(doc, perm);
    }

    const updatedDoc = await this.prisma.$transaction(async (tx) => {
      const needRescue = await this.isOrphanRescueNeeded(tx, doc);
      const normalizedOldTreePath = doc.treePath && doc.treePath.endsWith('/')
        ? doc.treePath
        : `${doc.treePath}/`;

      return needRescue
        ? this.executeOrphanRescueRestoration(tx, doc, normalizedOldTreePath)
        : this.executeInPlaceRestoration(tx, doc, normalizedOldTreePath);
    });

    const effectivePermission = await this.permissionGuard.resolveEffectivePermission(
      updatedDoc.current,
      { userId },
    );

    this.searchService?.syncDocuments(updatedDoc.restoredIds).catch(() => {});

    return this.mapToDetailResponse(updatedDoc.current, effectivePermission);
  }

  private async isOrphanRescueNeeded(tx: any, doc: any): Promise<boolean> {
    if (!doc.parentId) return false;
    const parent = await tx.document.findUnique({
      where: { id: doc.parentId },
    });
    return !parent || parent.workspaceId !== doc.workspaceId || parent.isDeleted;
  }

  private async executeOrphanRescueRestoration(
    tx: any,
    doc: any,
    normalizedOldTreePath: string,
  ): Promise<{ current: any; restoredIds: string[] }> {
    const lastRootDoc = await tx.document.findFirst({
      where: {
        workspaceId: doc.workspaceId,
        parentId: null,
        isDeleted: false,
      },
      orderBy: [
        { rank: 'desc' },
        { createdAt: 'desc' },
      ],
    });
    const rootRank = this.lexoRankService.generateBetween(lastRootDoc?.rank, undefined);
    const newTreePath = `/${doc.id}/`;

    const current = await tx.document.update({
      where: { id: doc.id },
      data: {
        parentId: null,
        treePath: newTreePath,
        rank: rootRank,
        isDeleted: false,
      },
    });

    const descendants = await tx.document.findMany({
      where: {
        workspaceId: doc.workspaceId,
        treePath: {
          startsWith: normalizedOldTreePath,
        },
        id: {
          not: doc.id,
        },
      },
      select: {
        id: true,
        treePath: true,
      },
    });

    for (const descendant of descendants) {
      const descendantPath = descendant.treePath.endsWith('/')
        ? descendant.treePath
        : `${descendant.treePath}/`;
      const suffix = descendantPath.startsWith(normalizedOldTreePath)
        ? descendantPath.slice(normalizedOldTreePath.length)
        : descendantPath.replace(/^\/+/, '');
      const replacedPath = `${newTreePath}${suffix}`;
      await tx.document.update({
        where: { id: descendant.id },
        data: {
          isDeleted: false,
          treePath: replacedPath,
        },
      });
    }

    return { current, restoredIds: [doc.id, ...descendants.map((d: any) => d.id)] };
  }

  private async executeInPlaceRestoration(
    tx: any,
    doc: any,
    normalizedOldTreePath: string,
  ): Promise<{ current: any; restoredIds: string[] }> {
    const current = await tx.document.update({
      where: { id: doc.id },
      data: {
        isDeleted: false,
      },
    });

    const descendants = await tx.document.findMany({
      where: {
        workspaceId: doc.workspaceId,
        treePath: {
          startsWith: normalizedOldTreePath,
        },
        id: {
          not: doc.id,
        },
      },
      select: { id: true },
    });

    await tx.document.updateMany({
      where: {
        workspaceId: doc.workspaceId,
        treePath: {
          startsWith: normalizedOldTreePath,
        },
        id: {
          not: doc.id,
        },
      },
      data: {
        isDeleted: false,
      },
    });

    return { current, restoredIds: [doc.id, ...descendants.map((d: any) => d.id)] };
  }

  /**
   * 彻底物理删除单篇文档及其子树节点。仅限空间管理员或所有者。
   */
  async purgeDocument(docId: string, userId: string): Promise<{ success: boolean; docId: string }> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc) {
      throw new NotFoundException('文档不存在');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: doc.workspaceId,
          userId,
        },
      },
    });
    if (!membership || (membership.role !== UserRole.OWNER && membership.role !== UserRole.ADMIN)) {
      throw new ForbiddenException('仅空间管理员或所有者可彻底粉碎文档');
    }

    const normalizedTreePath = doc.treePath && doc.treePath.endsWith('/')
      ? doc.treePath
      : `${doc.treePath}/`;

    const purgedDocs = await this.prisma.document.findMany({
      where: {
        workspaceId: doc.workspaceId,
        treePath: {
          startsWith: normalizedTreePath,
        },
      },
      select: { id: true },
    });
    const purgedDocIds = purgedDocs.map((d) => d.id);
    const attachedRows = purgedDocIds.length > 0 && this.prisma.attachment?.findMany
      ? await this.prisma.attachment.findMany({
          where: { workspaceId: doc.workspaceId, docId: { in: purgedDocIds } },
          select: { id: true, fileKey: true, fileSha256: true },
        })
      : [];

    await this.prisma.$transaction(async (tx) => {
      if (purgedDocIds.length > 0 && tx.attachment?.deleteMany) {
        await tx.attachment.deleteMany({
          where: { workspaceId: doc.workspaceId, docId: { in: purgedDocIds } },
        });
      }
      await tx.document.deleteMany({
        where: {
          workspaceId: doc.workspaceId,
          treePath: {
            startsWith: normalizedTreePath,
          },
        },
      });
    });

    for (const att of attachedRows) {
      await this.redis?.del?.(`attachment:status:${att.id}`)?.catch?.(() => {});
    }
    if (attachedRows.length > 0) {
      await this.attachmentService?.cleanupUnusedObjects(doc.workspaceId, attachedRows);
    }

    await this.auditService?.recordLog({
      workspaceId: doc.workspaceId,
      userId,
      action: AuditAction.DOC_PURGE,
      details: { purgedDocIds, purgedTitle: doc.title },
    });

    this.searchService?.deleteDocumentsIndex(purgedDocIds).catch(() => {});

    return { success: true, docId };
  }

  /**
   * 彻底物理清空工作空间回收站内的全部已删除文档。仅限空间管理员或所有者。
   */
  async emptyTrash(wsId: string, userId: string): Promise<{ success: boolean; count: number }> {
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
    if (!membership || (membership.role !== UserRole.OWNER && membership.role !== UserRole.ADMIN)) {
      throw new ForbiddenException('仅空间管理员或所有者可彻底清空回收站');
    }

    const docsToEmpty = await this.prisma.document.findMany({
      where: {
        workspaceId: wsId,
        isDeleted: true,
      },
      select: { id: true },
    });
    const emptyDocIds = docsToEmpty.map((d) => d.id);
    const attachedRows = emptyDocIds.length > 0 && this.prisma.attachment?.findMany
      ? await this.prisma.attachment.findMany({
          where: { workspaceId: wsId, docId: { in: emptyDocIds } },
          select: { id: true, fileKey: true, fileSha256: true },
        })
      : [];

    const result = await this.prisma.$transaction(async (tx) => {
      if (emptyDocIds.length > 0 && tx.attachment?.deleteMany) {
        await tx.attachment.deleteMany({
          where: { workspaceId: wsId, docId: { in: emptyDocIds } },
        });
      }
      return tx.document.deleteMany({
        where: {
          workspaceId: wsId,
          isDeleted: true,
        },
      });
    });

    for (const att of attachedRows) {
      await this.redis?.del?.(`attachment:status:${att.id}`)?.catch?.(() => {});
    }
    if (attachedRows.length > 0) {
      await this.attachmentService?.cleanupUnusedObjects(wsId, attachedRows);
    }

    await this.auditService?.recordLog({
      workspaceId: wsId,
      userId,
      action: AuditAction.TRASH_EMPTY,
      details: { count: result.count, emptyDocIds },
    });

    this.searchService?.deleteDocumentsIndex(emptyDocIds).catch(() => {});

    return { success: true, count: result.count };
  }

  private mapToDetailResponse(doc: any, permission: DocPermission): DocumentDetailResponse {
    return {
      id: doc.id,
      workspaceId: doc.workspaceId,
      parentId: doc.parentId,
      treePath: doc.treePath,
      rank: doc.rank,
      title: doc.title,
      contentAst: publicDocumentAst(doc.contentAst),
      contentMd: doc.contentMd,
      currentVersion: doc.currentVersion,
      isRestricted: doc.isRestricted,
      isLocked: doc.isLocked,
      lockedBy: doc.lockedBy,
      isDeleted: doc.isDeleted,
      createdBy: doc.createdBy,
      effectivePermission: permission,
      createdAt: typeof doc.createdAt?.toISOString === 'function' ? doc.createdAt.toISOString() : String(doc.createdAt),
      updatedAt: typeof doc.updatedAt?.toISOString === 'function' ? doc.updatedAt.toISOString() : String(doc.updatedAt),
    };
  }
}
