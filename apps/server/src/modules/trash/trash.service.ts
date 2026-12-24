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
  DocumentDetailResponse,
  TrashItemDto,
  UserRole,
  canManageDocumentAcls,
  isAtLeastEdit,
} from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { LexoRankService } from '../tree/lexorank.service';
import { DocumentPermissionGuard } from '../document/document-permission.guard';
import { publicDocumentAst } from '../../common/public-document-ast';
import { SearchService } from '../search/search.service';
import { AttachmentService } from '../attachment/attachment.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { lockWorkspaceForUpdate, runInTransaction } from '../../common';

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
   * 将文档及其整棵子树软删除（事务串行锁 + 子树定稿锁检查）。任一子节点处于加锁状态时抛 403。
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
    if (!isAtLeastEdit(effectivePermission)) {
      throw new ForbiddenException('只读权限无法删除文档');
    }

    const normalizedTreePath = doc.treePath && doc.treePath.endsWith('/') ? doc.treePath : `${doc.treePath}/`;

    const affectedDocIds = await runInTransaction(this.prisma, async (tx) => {
      await lockWorkspaceForUpdate(tx, doc.workspaceId);

      const latest = await tx.document.findUnique({
        where: { id: docId },
      });
      if (!latest || latest.isDeleted) {
        throw new NotFoundException('文档不存在或已被删除');
      }

      this.permissionGuard.assertUnlocked(latest);

      const treeDocs = await tx.document.findMany({
        where: {
          workspaceId: latest.workspaceId,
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

      if (treeDocs.some((d: any) => d.isLocked)) {
        throw new ForbiddenException('当前文档或其子树内存在定稿锁定状态的页面，请先解锁再删除');
      }

      await tx.document.updateMany({
        where: {
          workspaceId: latest.workspaceId,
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

      const ids = treeDocs.map((d: any) => d.id);
      if (!ids.includes(docId)) {
        ids.push(docId);
      }
      return ids;
    });

    await this.auditService
      ?.recordLog({
        workspaceId: doc.workspaceId,
        userId,
        docId,
        action: AuditAction.DOC_TRASH,
        details: { title: doc.title, affectedDocIds },
      })
      ?.catch?.(() => {});

    this.searchService?.syncDocuments(affectedDocIds).catch(() => {});
    this.redis
      ?.publish('channel:doc:acl_changed', JSON.stringify({ docId, affectedDocIds }))
      ?.catch?.(() => {});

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

    const visibleDocs: Array<{ doc: any; effectivePermission: DocPermission }> = [];
    for (const d of docs) {
      const perm = await this.permissionGuard.resolveEffectivePermission(
        d,
        { userId },
        undefined,
        this.prisma,
        { includeDeleted: true },
      );
      if (perm !== DocPermission.NONE) {
        visibleDocs.push({ doc: d, effectivePermission: perm });
      }
    }

    return visibleDocs.map(({ doc: d, effectivePermission }) => ({
      id: d.id,
      workspaceId: d.workspaceId,
      parentId: d.parentId,
      treePath: d.treePath,
      rank: d.rank,
      title: d.title,
      isDeleted: d.isDeleted,
      effectivePermission,
      createdAt: typeof d.createdAt?.toISOString === 'function' ? d.createdAt.toISOString() : String(d.createdAt),
      updatedAt: typeof d.updatedAt?.toISOString === 'function' ? d.updatedAt.toISOString() : String(d.updatedAt),
    }));
  }

  /**
   * 恢复软删除文档及其子树。若原父级已删除或仍在回收站中，自动将文档移至根目录，并继承最近受限祖先的 ACL 门控防止权限越权。
   */
  async restoreDocument(docId: string, userId: string): Promise<DocumentDetailResponse> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc) {
      throw new NotFoundException('文档不存在');
    }

    const prePermission = await this.permissionGuard.resolveEffectivePermission(
      doc,
      { userId },
      undefined,
      this.prisma,
      { includeDeleted: true },
    );
    if (prePermission === DocPermission.NONE) {
      throw new NotFoundException('文档不存在');
    }
    if (!isAtLeastEdit(prePermission)) {
      throw new ForbiddenException('只读权限无权恢复文档');
    }

    if (!doc.isDeleted) {
      return this.mapToDetailResponse(doc, prePermission);
    }

    const updatedDoc = await runInTransaction(this.prisma, async (tx) => {
      await lockWorkspaceForUpdate(tx, doc.workspaceId);

      const needRescue = await this.isOrphanRescueNeeded(tx, doc);
      const normalizedOldTreePath = doc.treePath && doc.treePath.endsWith('/')
        ? doc.treePath
        : `${doc.treePath}/`;

      const batchIds = await this.findLatestTrashBatchIds(tx, doc);

      return needRescue
        ? this.executeOrphanRescueRestoration(tx, doc, normalizedOldTreePath, batchIds, userId)
        : this.executeInPlaceRestoration(tx, doc, normalizedOldTreePath, batchIds);
    });

    const effectivePermission = await this.permissionGuard.resolveEffectivePermission(
      updatedDoc.current,
      { userId },
    );

    await this.auditService
      ?.recordLog({
        workspaceId: doc.workspaceId,
        userId,
        docId,
        action: AuditAction.DOC_RESTORE,
        details: { title: doc.title, restoredIds: updatedDoc.restoredIds },
      })
      ?.catch?.(() => {});

    this.searchService?.syncDocuments(updatedDoc.restoredIds).catch(() => {});

    return this.mapToDetailResponse(updatedDoc.current, effectivePermission);
  }

  private async findLatestTrashBatchIds(tx: any, doc: any): Promise<string[] | null> {
    if (typeof tx?.auditLog?.findFirst !== 'function') {
      return null;
    }
    const latestTrashLog = await tx.auditLog.findFirst({
      where: {
        workspaceId: doc.workspaceId,
        docId: doc.id,
        action: AuditAction.DOC_TRASH,
      },
      orderBy: { createdAt: 'desc' },
      select: { details: true },
    });
    const rawIds = latestTrashLog?.details?.affectedDocIds;
    if (!Array.isArray(rawIds)) {
      return null;
    }
    const ids = rawIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0);
    return ids.includes(doc.id) ? ids : null;
  }

  private buildRestoreDescendantWhere(
    doc: any,
    normalizedOldTreePath: string,
    batchIds: string[] | null,
  ) {
    return {
      workspaceId: doc.workspaceId,
      treePath: {
        startsWith: normalizedOldTreePath,
      },
      isDeleted: true,
      id: batchIds
        ? { in: batchIds.filter((id) => id !== doc.id) }
        : { not: doc.id },
    };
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
    batchIds: string[] | null,
    userId: string,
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

    // 若孤儿文档曾处于受限祖先下，移回根目录前继承最近受限祖先的访问控制列表，并清理旧 ACL/外链防止越权放大
    const inheritance = await this.permissionGuard.findRestrictedInheritance(doc, tx);
    const shouldInheritRestriction = Boolean(doc.isRestricted || inheritance);

    if (inheritance && !doc.isRestricted) {
      const boundaryPermission = await this.permissionGuard.resolveEffectivePermission(
        inheritance.boundaryId,
        { userId },
        undefined,
        tx,
        { includeDeleted: true },
      );
      if (
        !canManageDocumentAcls(
          boundaryPermission,
          inheritance.boundary.createdBy,
          userId,
          false,
        )
      ) {
        throw new ForbiddenException('仅受限边界的管理者可将孤儿子文档恢复至空间根目录');
      }
    }

    const current = await tx.document.update({
      where: { id: doc.id },
      data: {
        parentId: null,
        treePath: newTreePath,
        rank: rootRank,
        isDeleted: false,
        ...(shouldInheritRestriction ? { isRestricted: true } : {}),
      },
    });

    if (shouldInheritRestriction && !doc.isRestricted && inheritance) {
      await this.permissionGuard.applyRestrictedInheritance(tx, doc.id, inheritance, {
        replaceAcls: true,
      });
    }

    const descendants =
      batchIds && batchIds.length <= 1
        ? []
        : await tx.document.findMany({
            where: this.buildRestoreDescendantWhere(doc, normalizedOldTreePath, batchIds),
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

    // Reparent any still-trashed children outside this batch so their treePath stays valid
    // under the rescued root without resurrecting them.
    if (batchIds) {
      const remainingTrashed = await tx.document.findMany({
        where: {
          workspaceId: doc.workspaceId,
          treePath: { startsWith: normalizedOldTreePath },
          isDeleted: true,
          id: { notIn: batchIds },
        },
        select: { id: true, treePath: true },
      });
      for (const skipped of remainingTrashed) {
        const skippedPath = skipped.treePath.endsWith('/')
          ? skipped.treePath
          : `${skipped.treePath}/`;
        const suffix = skippedPath.startsWith(normalizedOldTreePath)
          ? skippedPath.slice(normalizedOldTreePath.length)
          : skippedPath.replace(/^\/+/, '');
        await tx.document.update({
          where: { id: skipped.id },
          data: {
            treePath: `${newTreePath}${suffix}`,
          },
        });
      }
    }

    const restoredIds = [doc.id, ...descendants.map((d: any) => d.id)];
    if (shouldInheritRestriction && typeof tx.documentShare?.deleteMany === 'function') {
      await tx.documentShare.deleteMany({
        where: { docId: { in: restoredIds } },
      });
    }

    return { current, restoredIds };
  }

  private async executeInPlaceRestoration(
    tx: any,
    doc: any,
    normalizedOldTreePath: string,
    batchIds: string[] | null,
  ): Promise<{ current: any; restoredIds: string[] }> {
    const current = await tx.document.update({
      where: { id: doc.id },
      data: {
        isDeleted: false,
      },
    });

    if (batchIds && batchIds.length <= 1) {
      return { current, restoredIds: [doc.id] };
    }

    const where = this.buildRestoreDescendantWhere(doc, normalizedOldTreePath, batchIds);
    const descendants = await tx.document.findMany({
      where,
      select: { id: true },
    });

    if (descendants.length > 0) {
      await tx.document.updateMany({
        where,
        data: {
          isDeleted: false,
        },
      });
    }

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

    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      { userId },
      undefined,
      this.prisma,
      { includeDeleted: true },
    );
    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档不存在');
    }
    if (perm !== DocPermission.OWNER && perm !== DocPermission.ADMIN) {
      throw new ForbiddenException('仅空间管理员或所有者可彻底粉碎文档');
    }
    if (!doc.isDeleted) {
      throw new BadRequestException('仅可彻底删除回收站内的文档，请先移入回收站');
    }

    const normalizedTreePath = doc.treePath && doc.treePath.endsWith('/')
      ? doc.treePath
      : `${doc.treePath}/`;

    const where = { workspaceId: doc.workspaceId, treePath: { startsWith: normalizedTreePath } };
    const { purgedDocIds, attachedRows } = await runInTransaction(this.prisma, async (tx) => {
      await lockWorkspaceForUpdate(tx, doc.workspaceId);
      const purgedDocs = await tx.document.findMany({
        where,
        select: { id: true, isLocked: true },
      });
      if (purgedDocs.some((item: any) => item.isLocked)) {
        throw new ForbiddenException('当前文档或子树存在定稿锁定节点，禁止彻底粉碎');
      }
      const purgedDocIds = purgedDocs.map((item: any) => item.id);
      const attachedRows =
        (await this.attachmentService?.markDocumentAttachmentsRemoved(
          tx,
          doc.workspaceId,
          purgedDocIds,
        )) ?? [];
      await tx.document.deleteMany({ where });
      return { purgedDocIds, attachedRows };
    });

    if (attachedRows.length > 0) {
      await this.attachmentService?.cleanupUnusedObjects(doc.workspaceId, attachedRows);
    }

    await this.auditService?.recordLog({
      workspaceId: doc.workspaceId,
      userId,
      action: AuditAction.DOC_PURGE,
      details: { purgedDocIds, purgedTitle: doc.title, documentTitle: doc.title },
    });

    this.searchService?.deleteDocumentsIndex(purgedDocIds).catch(() => {});
    this.redis
      ?.publish('channel:doc:acl_changed', JSON.stringify({ docId, affectedDocIds: purgedDocIds }))
      ?.catch?.(() => {});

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

    const where = { workspaceId: wsId, isDeleted: true };
    const { result, emptyDocIds, attachedRows } = await runInTransaction(this.prisma, async (tx) => {
      await lockWorkspaceForUpdate(tx, wsId);
      const docsToEmpty = await tx.document.findMany({
        where,
        select: {
          id: true,
          workspaceId: true,
          parentId: true,
          treePath: true,
          isRestricted: true,
          createdBy: true,
          isLocked: true,
          isDeleted: true,
        },
      });
      const normPath = (raw: string | null | undefined, id: string) => {
        const base = (raw || `/${id}/`).trim();
        const lead = base.startsWith('/') ? base : `/${base}`;
        return lead.endsWith('/') ? lead : `${lead}/`;
      };
      const blockedPaths: string[] = [];
      for (const candidate of docsToEmpty) {
        const cPath = normPath(candidate.treePath, candidate.id);
        if (candidate.isLocked) {
          blockedPaths.push(cPath);
          continue;
        }
        if (membership.role !== UserRole.OWNER) {
          const perm = await this.permissionGuard.resolveEffectivePermission(
            candidate,
            { userId },
            undefined,
            tx,
            { includeDeleted: true },
          );
          if (perm !== DocPermission.OWNER && perm !== DocPermission.ADMIN) {
            blockedPaths.push(cPath);
          }
        }
      }
      // 防止 PostgreSQL ON DELETE CASCADE 级联粉碎包含受限/锁定/未删子孙的父节点
      const allWorkspaceDocs =
        typeof tx.document.findMany === 'function' && docsToEmpty.length > 0
          ? await tx.document.findMany({
              where: { workspaceId: wsId, isDeleted: false },
              select: { id: true, treePath: true },
            })
          : [];
      for (const active of allWorkspaceDocs || []) {
        blockedPaths.push(normPath(active.treePath, active.id));
      }
      const deletableIds: string[] = [];
      for (const candidate of docsToEmpty) {
        const cPath = normPath(candidate.treePath, candidate.id);
        const hasBlockedInSubtree = blockedPaths.some((bp) => bp.startsWith(cPath));
        if (!hasBlockedInSubtree) {
          deletableIds.push(candidate.id);
        }
      }
      if (deletableIds.length === 0) {
        return { result: { count: 0 }, emptyDocIds: [] as string[], attachedRows: [] as any[] };
      }
      const attachedRows =
        (await this.attachmentService?.markDocumentAttachmentsRemoved(
          tx,
          wsId,
          deletableIds,
        )) ?? [];
      const result = await tx.document.deleteMany({
        where: { workspaceId: wsId, isDeleted: true, id: { in: deletableIds } },
      });
      return { result, emptyDocIds: deletableIds, attachedRows };
    });

    if (emptyDocIds.length === 0) {
      return { success: true, count: 0 };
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
    if (emptyDocIds.length > 0) {
      this.redis
        ?.publish('channel:doc:acl_changed', JSON.stringify({ affectedDocIds: emptyDocIds }))
        ?.catch?.(() => {});
    }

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
