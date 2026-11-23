import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  AclItemDto,
  DocPermission,
  DocumentDetailResponse,
  DocumentTreeNode,
  SetAclDto,
  UserRole,
} from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { LexoRankService } from '../tree/lexorank.service';
import { DocumentPermissionGuard } from './document-permission.guard';
import { publicDocumentAst } from '../../common/public-document-ast';
import { SearchService } from '../search/search.service';
import { CreateDocumentRequestDto } from './dto/create-document.dto';
import { UpdateDocumentTitleRequestDto } from './dto/update-document-title.dto';
import { MoveDocumentRequestDto } from './dto/move-document.dto';

@Injectable()
export class DocumentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lexoRankService: LexoRankService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly searchService?: SearchService,
  ) {}

  /** 创建新文档并生成初始版本快照。 */
  async create(userId: string, dto: CreateDocumentRequestDto): Promise<DocumentDetailResponse> {
    const { workspaceId, parentId, title } = dto;

    await this.assertWorkspaceMemberWritable(workspaceId, userId);

    const docId = randomUUID();
    const targetParentId = parentId && parentId.trim() ? parentId.trim() : null;
    const treePath = await this.resolveCreateTreePath(workspaceId, targetParentId, docId, userId);

    const docTitle = title && title.trim() ? title.trim() : '无标题';
    const contentAst = this.buildInitialContentAst(dto);
    const contentMd = '';
    const currentVersion = 1;

    const createdDoc = await this.prisma.$transaction(async (tx) => {
      const rank = await this.resolveInitialRank(tx, workspaceId, targetParentId);

      const doc = await tx.document.create({
        data: {
          id: docId,
          workspaceId,
          parentId: targetParentId,
          treePath,
          rank,
          title: docTitle,
          contentAst,
          contentMd,
          currentVersion,
          isRestricted: dto.isRestricted ?? false,
          isLocked: false,
          lockedBy: null,
          isDeleted: false,
          createdBy: userId,
        },
      });

      if (dto.isRestricted) {
        await tx.documentAcl.create({ data: { docId, userId, permission: 'EDIT' } });
      }
      await tx.documentVersion.create({
        data: {
          docId,
          versionNum: 1,
          title: docTitle,
          contentAst,
          contentMd,
          changeNote: 'Initial document creation',
          authorId: userId,
        },
      });

      return doc;
    });

    const effectivePermission = await this.permissionGuard.resolveEffectivePermission(
      createdDoc,
      { userId },
    );

    this.searchService?.syncDocument(createdDoc.id).catch(() => {});

    return this.mapToDetailResponse(createdDoc, effectivePermission);
  }

  private async assertWorkspaceMemberWritable(workspaceId: string, userId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!workspace) {
      throw new NotFoundException('工作空间不存在');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
    });
    if (!membership) {
      throw new ForbiddenException('您不是该工作空间的成员，无权在此空间创建文档');
    }
    if (membership.role === UserRole.VIEWER) {
      throw new ForbiddenException('只读成员无权创建文档');
    }
    return membership;
  }

  private async resolveCreateTreePath(
    workspaceId: string,
    targetParentId: string | null,
    docId: string,
    userId: string,
  ): Promise<string> {
    if (!targetParentId) {
      return `/${docId}/`;
    }

    const parent = await this.prisma.document.findUnique({
      where: { id: targetParentId },
    });
    if (!parent || parent.isDeleted) {
      throw new NotFoundException('父级页面不存在或已被删除');
    }
    if (parent.workspaceId !== workspaceId) {
      throw new BadRequestException('父页面不属于该工作空间');
    }

    const parentPerm = await this.permissionGuard.resolveEffectivePermission(parent, { userId });
    if (parentPerm === DocPermission.NONE) {
      // 无权限时抛 NotFound，避免响应差异暴露文档 ID 存在性
      throw new NotFoundException('父级页面不存在或已被删除');
    }
    if (parentPerm === DocPermission.READ) {
      throw new ForbiddenException('只读权限无法在此页面下创建子页面');
    }

    return `${parent.treePath}${docId}/`;
  }

  private buildInitialContentAst(dto: CreateDocumentRequestDto) {
    const initialMeta: Record<string, any> = {};
    if (dto.icon) initialMeta.icon = dto.icon;
    if (dto.cover) initialMeta.cover = dto.cover;
    const contentAst = dto.initialAst || {
      type: 'doc',
      ...(Object.keys(initialMeta).length > 0 ? { meta: initialMeta } : {}),
      content: [],
    };
    if (dto.initialAst && (dto.icon || dto.cover)) {
      (contentAst as any).meta = { ...((contentAst as any).meta || {}), ...initialMeta };
    }
    return contentAst;
  }

  private async resolveInitialRank(
    tx: any,
    workspaceId: string,
    targetParentId: string | null,
  ): Promise<string> {
    const lastSibling = await tx.document.findFirst({
      where: {
        workspaceId,
        parentId: targetParentId,
        isDeleted: false,
      },
      orderBy: [
        { rank: 'desc' },
        { createdAt: 'desc' },
      ],
    });
    return this.lexoRankService.calculateMidRank(
      lastSibling ? lastSibling.rank : undefined,
      undefined,
    );
  }

  /** 获取工作空间内的多级文档树，按 ACL 过滤受限子树。 */
  async getWorkspaceTree(workspaceId: string, userId: string): Promise<DocumentTreeNode[]> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!workspace) {
      throw new NotFoundException('工作空间不存在');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
    });
    if (!membership) {
      throw new ForbiddenException('您不是该工作空间的成员，无权访问');
    }

    const docs = await this.prisma.document.findMany({
      where: {
        workspaceId,
        isDeleted: false,
      },
      select: {
        id: true,
        parentId: true,
        workspaceId: true,
        title: true,
        treePath: true,
        rank: true,
        isRestricted: true,
        isLocked: true,
        lockedBy: true,
        contentAst: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [
        { rank: 'asc' },
        { createdAt: 'asc' },
      ],
    });

    const visibleDocs = await this.filterVisibleDocumentsByAcl(docs, membership.role, userId);
    return this.buildTreeHierarchy(visibleDocs);
  }

  private async filterVisibleDocumentsByAcl(
    docs: any[],
    membershipRole: string,
    userId: string,
  ): Promise<any[]> {
    // 空间所有者拥有全空间文档完全可见性
    if (membershipRole === UserRole.OWNER) {
      return docs;
    }

    const restrictedDocs = docs.filter((d) => d.isRestricted);
    if (restrictedDocs.length === 0) {
      return docs;
    }

    const restrictedDocIds = restrictedDocs.map((d) => d.id);
    const acls = await this.prisma.documentAcl.findMany({
      where: {
        docId: { in: restrictedDocIds },
        userId,
      },
    });
    const allowedAclDocIds = new Set(acls.map((a: any) => a.docId));
    const restrictedSet = new Set(restrictedDocIds);

    return docs.filter((doc) => {
      const pathIds = doc.treePath ? doc.treePath.split('/').filter(Boolean) : [];
      if (!pathIds.includes(doc.id)) {
        pathIds.push(doc.id);
      }
      const reversePathIds = [...pathIds].reverse();
      const nearestRestrictedId = reversePathIds.find((id) => restrictedSet.has(id));
      if (nearestRestrictedId && !allowedAclDocIds.has(nearestRestrictedId)) {
        return false;
      }
      return true;
    });
  }

  private buildTreeHierarchy(visibleDocs: any[]): DocumentTreeNode[] {
    const nodeMap = new Map<string, DocumentTreeNode>();
    const rootNodes: DocumentTreeNode[] = [];

    for (const doc of visibleDocs) {
      const meta = (doc.contentAst as any)?.meta;
      nodeMap.set(doc.id, {
        id: doc.id,
        parentId: doc.parentId,
        workspaceId: doc.workspaceId,
        title: doc.title,
        treePath: doc.treePath,
        rank: doc.rank,
        isRestricted: doc.isRestricted,
        isLocked: doc.isLocked,
        lockedBy: doc.lockedBy,
        icon: meta?.icon || null,
        cover: meta?.cover || null,
        children: [],
        createdAt: typeof doc.createdAt?.toISOString === 'function' ? doc.createdAt.toISOString() : String(doc.createdAt),
        updatedAt: typeof doc.updatedAt?.toISOString === 'function' ? doc.updatedAt.toISOString() : String(doc.updatedAt),
      });
    }

    for (const doc of visibleDocs) {
      const node = nodeMap.get(doc.id)!;
      if (doc.parentId && nodeMap.has(doc.parentId)) {
        nodeMap.get(doc.parentId)!.children!.push(node);
      } else {
        rootNodes.push(node);
      }
    }

    return rootNodes;
  }

  /** 获取单篇文档详情及有效权限。外链访问免登录。 */
  async findById(
    docId: string,
    userId: string,
    sharePayload?: { docId: string; permission: string; allowExport?: boolean; [key: string]: any },
  ): Promise<DocumentDetailResponse> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    // 外链凭据允许访客免登录查阅
    const isShareAccess = Boolean(sharePayload && sharePayload.docId === doc.id);
    if (!isShareAccess) {
            const membership = await this.prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: doc.workspaceId,
            userId,
          },
        },
      });
      if (!membership) {
        throw new ForbiddenException('您不是该工作空间的成员，无权访问');
      }
    }

        const permission = await this.permissionGuard.resolveEffectivePermission(
      doc,
      { userId },
      sharePayload,
    );
    if (permission === DocPermission.NONE) {
      // 无权限时抛 NotFound，避免响应差异暴露文档 ID 存在性
      throw new NotFoundException('文档不存在或已被删除');
    }

    return this.mapToDetailResponse(doc, permission);
  }

  /** 更新文档标题。他人锁定中时抛 423。 */
  async updateTitle(
    docId: string,
    userId: string,
    dto: UpdateDocumentTitleRequestDto,
  ): Promise<DocumentDetailResponse> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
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
      throw new ForbiddenException('您不是该工作空间的成员，无权访问');
    }

        const permission = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (permission === DocPermission.NONE) {
      // 无权限时抛 NotFound，避免响应差异暴露文档 ID 存在性
      throw new NotFoundException('文档不存在或已被删除');
    }
    if (permission === DocPermission.READ) {
      throw new ForbiddenException('只读权限无法修改文档标题');
    }

        if (doc.isLocked && doc.lockedBy && doc.lockedBy !== userId) {
      throw new ForbiddenException('文档已被其他用户锁定，无法修改');
    }

    const title = dto.title?.trim();
    if (!title) {
      throw new BadRequestException('文档标题不能为空');
    }

    const updated = await this.prisma.document.update({
      where: { id: docId },
      data: {
        title,
      },
    });

    this.searchService?.syncDocument(docId).catch(() => {});

    return this.mapToDetailResponse(updated, permission);
  }

  /** 跨级迁移文档位置，更新排序权重与子树物化路径。校验防环与锁定态。 */
  async move(
    docId: string,
    userId: string,
    dto: MoveDocumentRequestDto,
  ): Promise<DocumentDetailResponse> {
    const { doc, membership } = await this.assertDocumentAccessible(docId, userId);

    const targetParentId =
      dto.targetParentId && dto.targetParentId.trim() ? dto.targetParentId.trim() : null;

    const targetParent = await this.validateMoveTargetParent(
      doc,
      targetParentId,
      userId,
      membership.role,
    );

    const oldTreePath =
      doc.treePath && doc.treePath.startsWith('/')
        ? doc.treePath.endsWith('/')
          ? doc.treePath
          : `${doc.treePath}/`
        : `/${docId}/`;

    await this.assertDocumentAndSubtreeUnlocked(doc, oldTreePath, userId);

    const parentPath = targetParent
      ? targetParent.treePath.endsWith('/')
        ? targetParent.treePath
        : `${targetParent.treePath}/`
      : '/';
    const newTreePath = targetParent ? `${parentPath}${docId}/` : `/${docId}/`;

    const updatedDoc = await this.prisma.$transaction(async (tx) => {
      return this.executeMoveTransaction(tx, doc, targetParentId, newTreePath, oldTreePath, dto);
    });

    const effectivePermission = await this.permissionGuard.resolveEffectivePermission(
      updatedDoc.current,
      { userId },
    );

    this.searchService?.syncDocuments(updatedDoc.movedIds).catch(() => {});

    return this.mapToDetailResponse(updatedDoc.current, effectivePermission);
  }

  private async assertDocumentAccessible(docId: string, userId: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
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
      throw new ForbiddenException('您不是该工作空间的成员，无权访问');
    }

    const currentPerm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (currentPerm === DocPermission.NONE) {
      // 无权限时抛 NotFound，避免响应差异暴露文档 ID 存在性
      throw new NotFoundException('文档不存在或已被删除');
    }
    if (currentPerm === DocPermission.READ) {
      throw new ForbiddenException('只读权限无法移动文档');
    }

    return { doc, membership };
  }

  private async validateMoveTargetParent(
    doc: any,
    targetParentId: string | null,
    userId: string,
    membershipRole: string,
  ): Promise<any> {
    if (targetParentId === doc.id) {
      throw new BadRequestException('禁止将页面移动到其自身或其子孙节点下方（环路阻断）');
    }

    if (!targetParentId) {
      if (membershipRole === UserRole.VIEWER) {
        throw new ForbiddenException('只读成员无权在空间根目录移动文档');
      }
      return null;
    }

    const targetParent = await this.prisma.document.findUnique({
      where: { id: targetParentId },
    });
    if (!targetParent || targetParent.isDeleted) {
      throw new NotFoundException('目标父级页面不存在或已被删除');
    }

    if (targetParent.workspaceId !== doc.workspaceId) {
      throw new BadRequestException('目标父页面不属于该工作空间');
    }

    this.lexoRankService.validateCycle(doc.id, targetParent.treePath);

    const targetParentPerm = await this.permissionGuard.resolveEffectivePermission(targetParent, {
      userId,
    });
    if (targetParentPerm === DocPermission.NONE) {
      throw new NotFoundException('目标父级页面不存在或已被删除');
    }
    if (targetParentPerm === DocPermission.READ) {
      throw new ForbiddenException('缺少目标父页面的编辑权限，无法移入');
    }

    return targetParent;
  }

  private async assertDocumentAndSubtreeUnlocked(doc: any, oldTreePath: string, userId: string) {
    if (doc.isLocked && doc.lockedBy && doc.lockedBy !== userId) {
      throw new ForbiddenException('当前文档或其子孙节点已被其他用户锁定，无法移动');
    }

    const subtreeDocs = await this.prisma.document.findMany({
      where: {
        workspaceId: doc.workspaceId,
        treePath: {
          startsWith: oldTreePath,
        },
        isDeleted: false,
        isLocked: true,
      },
      select: {
        id: true,
        title: true,
        isLocked: true,
        lockedBy: true,
      },
    });

    const lockedByOther = subtreeDocs.find(
      (d) => d.isLocked && d.lockedBy && d.lockedBy !== userId,
    );
    if (lockedByOther) {
      throw new ForbiddenException('当前文档或其子孙节点已被其他用户锁定，无法移动');
    }
  }

  private async executeMoveTransaction(
    tx: any,
    doc: any,
    targetParentId: string | null,
    newTreePath: string,
    oldTreePath: string,
    dto: MoveDocumentRequestDto,
  ) {
    let prevRank = dto.prevRank?.trim() || undefined;
    let nextRank = dto.nextRank?.trim() || undefined;

    if (!prevRank && !nextRank) {
      const lastSibling = await tx.document.findFirst({
        where: {
          workspaceId: doc.workspaceId,
          parentId: targetParentId,
          isDeleted: false,
          id: { not: doc.id },
        },
        orderBy: [
          { rank: 'desc' },
          { createdAt: 'desc' },
        ],
      });
      if (lastSibling) {
        prevRank = lastSibling.rank;
      }
    }

    const newRank = this.lexoRankService.generateBetween(prevRank, nextRank);

    const current = await tx.document.update({
      where: { id: doc.id },
      data: {
        parentId: targetParentId,
        rank: newRank,
        treePath: newTreePath,
      },
    });

    const descendantIds = await this.cascadeSubtreePathUpdates(tx, doc, oldTreePath, newTreePath);
    return { current, movedIds: [doc.id, ...descendantIds] };
  }

  private async cascadeSubtreePathUpdates(
    tx: any,
    doc: any,
    oldTreePath: string,
    newTreePath: string,
  ): Promise<string[]> {
    if (oldTreePath === newTreePath || oldTreePath.length <= 1) {
      return [];
    }

    const descendants = await tx.document.findMany({
      where: {
        workspaceId: doc.workspaceId,
        treePath: {
          startsWith: oldTreePath,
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
      const suffix = descendant.treePath.slice(oldTreePath.length);
      const replacedPath = `${newTreePath}${suffix}`;
      await tx.document.update({
        where: { id: descendant.id },
        data: {
          treePath: replacedPath,
        },
      });
    }

    return descendants.map((d) => d.id);
  }

  private mapToDetailResponse(doc: any, permission: DocPermission): DocumentDetailResponse {
    const meta = (doc.contentAst as any)?.meta;
    return {
      id: doc.id,
      workspaceId: doc.workspaceId,
      parentId: doc.parentId,
      treePath: doc.treePath,
      rank: doc.rank,
      title: doc.title,
      contentAst: publicDocumentAst(doc.contentAst),
      collabRevision: (doc.contentAst as any)?._syncnoteResetId || 'initial',
      contentMd: doc.contentMd,
      currentVersion: doc.currentVersion,
      isRestricted: doc.isRestricted,
      isLocked: doc.isLocked,
      lockedBy: doc.lockedBy,
      isDeleted: doc.isDeleted,
      createdBy: doc.createdBy,
      effectivePermission: permission,
      icon: meta?.icon || null,
      cover: meta?.cover || null,
      createdAt: typeof doc.createdAt?.toISOString === 'function' ? doc.createdAt.toISOString() : String(doc.createdAt),
      updatedAt: typeof doc.updatedAt?.toISOString === 'function' ? doc.updatedAt.toISOString() : String(doc.updatedAt),
    };
  }

  /** 更新文档图标、封面与描述元数据。 */
  async updateDocumentMeta(
    docId: string,
    userId: string,
    meta: { icon?: string | null; cover?: string | null },
    sharePayload?: any,
  ): Promise<DocumentDetailResponse> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const permission = await this.permissionGuard.resolveEffectivePermission(
      doc,
      { userId },
      sharePayload,
    );

    if (
      permission !== DocPermission.EDIT &&
      permission !== DocPermission.ADMIN &&
      permission !== DocPermission.OWNER
    ) {
      throw new ForbiddenException('没有该文档的编辑权限');
    }

    const currentAst = (doc.contentAst as Record<string, any>) || { type: 'doc', content: [] };
    const currentMeta = currentAst.meta || {};
    const nextMeta = { ...currentMeta };

    if (meta.icon !== undefined) {
      if (meta.icon === null || meta.icon === '') {
        delete nextMeta.icon;
      } else {
        nextMeta.icon = meta.icon;
      }
    }

    if (meta.cover !== undefined) {
      if (meta.cover === null || meta.cover === '') {
        delete nextMeta.cover;
      } else {
        nextMeta.cover = meta.cover;
      }
    }

    currentAst.meta = nextMeta;

    const updatedDoc = await this.prisma.document.update({
      where: { id: docId },
      data: {
        contentAst: currentAst,
      },
    });

    return this.mapToDetailResponse(updatedDoc, permission);
  }

  async getAcls(
    docId: string,
    userId: string,
  ): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const permission = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const acls = await this.prisma.documentAcl.findMany({
      where: { docId },
      include: {
        user: {
          select: { id: true, username: true, email: true },
        },
      },
    });

    return {
      isRestricted: doc.isRestricted,
      whitelist: acls.map((a: any) => ({
        userId: a.userId,
        username: a.user?.username || '',
        email: a.user?.email || '',
        permission: (a.permission?.toUpperCase() === 'EDIT' ? 'EDIT' : 'READ') as 'READ' | 'EDIT',
      })),
    };
  }

  async setAcls(
    docId: string,
    userId: string,
    dto: SetAclDto,
  ): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const permission = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (permission !== DocPermission.OWNER && permission !== DocPermission.ADMIN &&
        !(doc.createdBy === userId && permission === DocPermission.EDIT)) {
      throw new ForbiddenException('仅管理员或文档所有者可配置权限门控');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.document.update({
        where: { id: docId },
        data: { isRestricted: dto.isRestricted },
      });

      await tx.documentAcl.deleteMany({
        where: { docId },
      });

      const whitelist = [...(dto.whitelist || [])];
      if (dto.isRestricted && doc.createdBy === userId && permission === DocPermission.EDIT &&
          !whitelist.some((entry) => entry.userId === userId)) {
        whitelist.push({ userId, permission: 'EDIT' });
      }
      if (whitelist.length > 0) {
        await tx.documentAcl.createMany({
          data: whitelist.map((w) => ({
            docId,
            userId: w.userId,
            permission: w.permission,
          })),
        });
      }
    });

    const normalizedTreePath = doc.treePath && doc.treePath.endsWith('/')
      ? doc.treePath
      : `${doc.treePath}/`;

    const treeDocs = await this.prisma.document.findMany({
      where: {
        workspaceId: doc.workspaceId,
        treePath: {
          startsWith: normalizedTreePath,
        },
        isDeleted: false,
      },
      select: { id: true },
    });
    const syncDocIds = treeDocs.map((d) => d.id);
    if (!syncDocIds.includes(docId)) {
      syncDocIds.push(docId);
    }

    this.searchService?.syncDocuments(syncDocIds).catch(() => {});

    return this.getAcls(docId, userId);
  }
}
