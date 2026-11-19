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

  /**
   * 1. 新建页面 (POST /api/v1/documents)
   */
  async create(userId: string, dto: CreateDocumentRequestDto): Promise<DocumentDetailResponse> {
    const { workspaceId, parentId, title, initialAst } = dto;

    // 1.1 校验空间存在性
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!workspace) {
      throw new NotFoundException('工作空间不存在');
    }

    // 1.2 校验成员身份与编辑权限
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

    const docId = randomUUID();
    const targetParentId = parentId && parentId.trim() ? parentId.trim() : null;
    let treePath: string;

    // 1.3 父级页面校验与物化路径计算
    if (targetParentId) {
      const parent = await this.prisma.document.findUnique({
        where: { id: targetParentId },
      });
      if (!parent || parent.isDeleted) {
        throw new NotFoundException('父级页面不存在或已被删除');
      }
      if (parent.workspaceId !== workspaceId) {
        throw new BadRequestException('父页面不属于该工作空间');
      }

      // 校验在父页面上的操作权限
      const parentPerm = await this.permissionGuard.resolveEffectivePermission(parent, { userId });
      if (parentPerm === DocPermission.NONE) {
        // 安全模糊化处理：无权访问的受限页面等同于不存在，防范 ID 嗅探
        throw new NotFoundException('父级页面不存在或已被删除');
      }
      if (parentPerm === DocPermission.READ) {
        throw new ForbiddenException('只读权限无法在此页面下创建子页面');
      }

      treePath = `${parent.treePath}${docId}/`;
    } else {
      treePath = `/${docId}/`;
    }

    const docTitle = title && title.trim() ? title.trim() : '无标题';
    const initialMeta: Record<string, any> = {};
    if (dto.icon) initialMeta.icon = dto.icon;
    if (dto.cover) initialMeta.cover = dto.cover;
    const contentAst = initialAst || {
      type: 'doc',
      ...(Object.keys(initialMeta).length > 0 ? { meta: initialMeta } : {}),
      content: [],
    };
    if (initialAst && (dto.icon || dto.cover)) {
      (contentAst as any).meta = { ...((contentAst as any).meta || {}), ...initialMeta };
    }
    const contentMd = '';
    const currentVersion = 1;

    // 1.5 事务持久化文档实体与初始快照版本
    const createdDoc = await this.prisma.$transaction(async (tx) => {
      // 1.4 在事务中计算同层末尾排序权重 (LexoRank)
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
      const rank = this.lexoRankService.calculateMidRank(
        lastSibling ? lastSibling.rank : undefined,
        undefined,
      );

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

  /**
   * 2. 获取目录树 (GET /api/v1/workspaces/:wsId/tree)
   */
  async getWorkspaceTree(workspaceId: string, userId: string): Promise<DocumentTreeNode[]> {
    // 2.1 校验空间存在性
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!workspace) {
      throw new NotFoundException('工作空间不存在');
    }

    // 2.2 校验成员身份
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

    // 2.3 获取所有未删除文档，按 rank ASC, createdAt ASC 排序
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

    // 2.4 ACL 门控过滤 (Owner 绕过，其他角色剔除受阻断子树)
    let visibleDocs = docs;
    if (membership.role !== UserRole.OWNER) {
      const restrictedDocs = docs.filter((d) => d.isRestricted);
      if (restrictedDocs.length > 0) {
        const restrictedDocIds = restrictedDocs.map((d) => d.id);
        const acls = await this.prisma.documentAcl.findMany({
          where: {
            docId: { in: restrictedDocIds },
            userId,
          },
        });
        const allowedAclDocIds = new Set(acls.map((a: any) => a.docId));
        const restrictedSet = new Set(restrictedDocIds);

        visibleDocs = docs.filter((doc) => {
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
    }

    // 2.5 内存高效组装无限多级嵌套树形 JSON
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

  /**
   * 3. 读取单篇文档 (GET /api/v1/documents/:docId)
   */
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

    // 若携带有效受控外链分享凭据，无需校验工作空间成员资格（访客免登录查阅）
    const isShareAccess = Boolean(sharePayload && sharePayload.docId === doc.id);
    if (!isShareAccess) {
      // 校验空间成员身份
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

    // 校验三级有效权限
    const permission = await this.permissionGuard.resolveEffectivePermission(
      doc,
      { userId },
      sharePayload,
    );
    if (permission === DocPermission.NONE) {
      // 安全模糊化处理：无权访问的受限页面等同于不存在，统一返回 404，防范 ID 嗅探
      throw new NotFoundException('文档不存在或已被删除');
    }

    return this.mapToDetailResponse(doc, permission);
  }

  /**
   * 4. 更新文档标题 (PATCH /api/v1/documents/:docId/title)
   */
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

    // 校验空间成员身份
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

    // 校验权限
    const permission = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (permission === DocPermission.NONE) {
      // 安全模糊化处理：无权访问的受限页面等同于不存在，统一返回 404，防范 ID 嗅探
      throw new NotFoundException('文档不存在或已被删除');
    }
    if (permission === DocPermission.READ) {
      throw new ForbiddenException('只读权限无法修改文档标题');
    }

    // 校验文档锁定态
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

  /**
   * 5. 跨级拖拽迁移与防环校验 (PATCH /api/v1/documents/:docId/move)
   */
  async move(
    docId: string,
    userId: string,
    dto: MoveDocumentRequestDto,
  ): Promise<DocumentDetailResponse> {
    // 5.1 校验文档存在性与软删除状态
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    // 5.2 校验空间成员身份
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

    // 5.3 校验当前文档的操作权限 (DocPermission.EDIT 及以上)
    const currentPerm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (currentPerm === DocPermission.NONE) {
      // 安全模糊化处理：无权访问的受限页面等同于不存在
      throw new NotFoundException('文档不存在或已被删除');
    }
    if (currentPerm === DocPermission.READ) {
      throw new ForbiddenException('只读权限无法移动文档');
    }

    // 5.4 目标父节点预处理与防环校验 (BR-04, BR-05)
    const targetParentId =
      dto.targetParentId && dto.targetParentId.trim() ? dto.targetParentId.trim() : null;

    if (targetParentId === docId) {
      throw new BadRequestException('禁止将页面移动到其自身或其子孙节点下方（环路阻断）');
    }

    let targetParent: any = null;
    if (targetParentId) {
      targetParent = await this.prisma.document.findUnique({
        where: { id: targetParentId },
      });
      if (!targetParent || targetParent.isDeleted) {
        throw new NotFoundException('目标父级页面不存在或已被删除');
      }

      // 跨工作空间安全校验（BR-05）
      if (targetParent.workspaceId !== doc.workspaceId) {
        throw new BadRequestException('目标父页面不属于该工作空间');
      }

      // 防环校验（Cycle Detection）：检查目标父级 tree_path 是否包含当前节点 (BR-04)
      this.lexoRankService.validateCycle(docId, targetParent.treePath);

      // 校验目标父页面的编辑权限 (EDIT 及以上)
      const targetParentPerm = await this.permissionGuard.resolveEffectivePermission(targetParent, {
        userId,
      });
      if (targetParentPerm === DocPermission.NONE) {
        throw new NotFoundException('目标父级页面不存在或已被删除');
      }
      if (targetParentPerm === DocPermission.READ) {
        throw new ForbiddenException('缺少目标父页面的编辑权限，无法移入');
      }
    } else {
      // 移动到空间根节点：若空间角色为只读，则拒绝移动到根目录
      if (membership.role === UserRole.VIEWER) {
        throw new ForbiddenException('只读成员无权在空间根目录移动文档');
      }
    }

    // 5.5 排他锁校验：若当前文档或子树文档被他人加锁，拒绝移动
    if (doc.isLocked && doc.lockedBy && doc.lockedBy !== userId) {
      throw new ForbiddenException('当前文档或其子孙节点已被其他用户锁定，无法移动');
    }

    const oldTreePath =
      doc.treePath && doc.treePath.startsWith('/')
        ? doc.treePath.endsWith('/')
          ? doc.treePath
          : `${doc.treePath}/`
        : `/${docId}/`;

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

    // 5.6 事务内权重计算与物化路径级联更新
    const parentPath = targetParent
      ? targetParent.treePath.endsWith('/')
        ? targetParent.treePath
        : `${targetParent.treePath}/`
      : '/';
    const newTreePath = targetParent ? `${parentPath}${docId}/` : `/${docId}/`;

    const updatedDoc = await this.prisma.$transaction(async (tx) => {
      // 5.6.1 事务内计算移动后的新 Rank
      let prevRank = dto.prevRank?.trim() || undefined;
      let nextRank = dto.nextRank?.trim() || undefined;

      // 若未指定 prevRank 与 nextRank（例如将文档拖拽移入某个文件夹或空间根目录未指定具体相邻元素），
      // 则自动追加到目标父级的同层末尾，排在已有所有子页面的最后
      if (!prevRank && !nextRank) {
        const lastSibling = await tx.document.findFirst({
          where: {
            workspaceId: doc.workspaceId,
            parentId: targetParentId,
            isDeleted: false,
            id: { not: docId },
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

      // a. 更新当前文档的 parentId, rank, treePath
      const current = await tx.document.update({
        where: { id: docId },
        data: {
          parentId: targetParentId,
          rank: newRank,
          treePath: newTreePath,
        },
      });

      // b. 若物化路径发生改变且含有子孙节点，批量将子孙节点的 treePath 前缀替换为 newTreePath
      let descendantIds: string[] = [];
      if (oldTreePath !== newTreePath && oldTreePath.length > 1) {
        const descendants = await tx.document.findMany({
          where: {
            workspaceId: doc.workspaceId,
            treePath: {
              startsWith: oldTreePath,
            },
            id: {
              not: docId,
            },
          },
          select: {
            id: true,
            treePath: true,
          },
        });
        descendantIds = descendants.map((d) => d.id);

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
      }

      return { current, movedIds: [docId, ...descendantIds] };
    });

    // 5.7 返回更新后的完整文档详情
    const effectivePermission = await this.permissionGuard.resolveEffectivePermission(
      updatedDoc.current,
      { userId },
    );

    this.searchService?.syncDocuments(updatedDoc.movedIds).catch(() => {});

    return this.mapToDetailResponse(updatedDoc.current, effectivePermission);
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

  /**
   * 4.1 更新文档门面元数据 (PATCH /api/v1/documents/:docId/meta)
   */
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
