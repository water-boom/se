import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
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

@Injectable()
export class TrashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lexoRankService: LexoRankService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly searchService?: SearchService,
  ) {}

  /**
   * 1. 页面软删除入回收站 (API-20 DELETE /api/v1/documents/:docId)
   * 在事务中将当前文档及其整棵子树标记为 isDeleted = true；
   * 若当前文档或子树内文档处于他人加锁状态，抛出 403 异常拒绝删除。
   */
  async softDelete(docId: string, userId: string): Promise<{ success: boolean; docId: string }> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    // 校验当前用户的文档权限（必须具备 EDIT / ADMIN / OWNER 权限）
    const effectivePermission = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (effectivePermission === DocPermission.NONE) {
      throw new NotFoundException('文档不存在或已被删除');
    }
    if (effectivePermission === DocPermission.READ) {
      throw new ForbiddenException('只读权限无法删除文档');
    }

    const normalizedTreePath = doc.treePath && doc.treePath.endsWith('/') ? doc.treePath : `${doc.treePath}/`;

    // 检查当前文档及其整棵子树是否有人持锁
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

    const isLockedByOthers = treeDocs.some(
      (d) => d.isLocked && d.lockedBy !== userId,
    );
    if (isLockedByOthers) {
      throw new ForbiddenException('当前文档或其子树内存在处于他人加锁状态的页面，拒绝删除');
    }

    // 事务批量软删除子树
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
   * 2. 回收站文档列表 (API-21 GET /api/v1/workspaces/:wsId/trash)
   * 查询当前工作空间中所有 isDeleted = true 的页面，按更新时间倒序。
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
   * 3. 回收站单文档恢复与孤儿自愈 (API-22 POST /api/v1/documents/:docId/restore)
   * 孤儿根自愈机制（Orphan Safe-Rescue，设计文档 6.5 节）:
   * 检查原父级 parentId；
   * 若原父级存在且处于正常状态（!parent.isDeleted）：直接恢复挂载回原处；
   * 若原父级已被物理删除（!parent）或原父级仍处于回收站中（parent.isDeleted === true）：
   * 触发孤儿自愈，将 parentId 置空，物化路径重置为 /${docId}/，分配空间根目录最新排序 rank；
   * 将当前文档及其所有挂载在其下的子孙节点原子恢复 isDeleted = false，更新子孙节点新物化路径。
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
      let needRescueToRoot = false;

      if (doc.parentId) {
        const parent = await tx.document.findUnique({
          where: { id: doc.parentId },
        });
        if (!parent || parent.workspaceId !== doc.workspaceId || parent.isDeleted) {
          needRescueToRoot = true;
        }
      }

      const normalizedOldTreePath = doc.treePath && doc.treePath.endsWith('/')
        ? doc.treePath
        : `${doc.treePath}/`;

      if (needRescueToRoot) {
        // 孤儿自愈：计算根目录末尾 rank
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

        // 恢复子孙节点并重构物化路径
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

        return { current, restoredIds: [doc.id, ...descendants.map((d) => d.id)] };
      } else {
        // 原父正常，直接在原位恢复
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

        // 将子孙节点原子恢复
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

        return { current, restoredIds: [doc.id, ...descendants.map((d) => d.id)] };
      }
    });

    const effectivePermission = await this.permissionGuard.resolveEffectivePermission(
      updatedDoc.current,
      { userId },
    );

    this.searchService?.syncDocuments(updatedDoc.restoredIds).catch(() => {});

    return this.mapToDetailResponse(updatedDoc.current, effectivePermission);
  }

  /**
   * 4. 彻底物理粉碎单篇文档 (API-23 DELETE /api/v1/documents/:docId/purge)
   * 仅限空间 ADMIN / OWNER 可粉碎；物理级联删除当前文档及其子树节点。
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

    await this.prisma.$transaction(async (tx) => {
      await tx.document.deleteMany({
        where: {
          workspaceId: doc.workspaceId,
          treePath: {
            startsWith: normalizedTreePath,
          },
        },
      });
    });

    this.searchService?.deleteDocumentsIndex(purgedDocIds).catch(() => {});

    return { success: true, docId };
  }

  /**
   * 5. 管理员一键彻底清空工作空间回收站 (API-24 DELETE /api/v1/workspaces/:wsId/trash)
   * 仅限空间 ADMIN / OWNER；物理批量删除当前空间所有 isDeleted = true 的页面及其级联关联。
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

    const result = await this.prisma.$transaction(async (tx) => {
      return tx.document.deleteMany({
        where: {
          workspaceId: wsId,
          isDeleted: true,
        },
      });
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
