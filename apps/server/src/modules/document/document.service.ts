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
  AuditAction,
  DocPermission,
  DocumentDetailResponse,
  DocumentTreeNode,
  SetAclDto,
  UpdateDocumentMetaDto,
  UserRole,
  astToMarkdown,
  canManageDocumentAcls,
  isAtLeastEdit,
  resolveDocumentAccess,
} from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { LexoRankService } from '../tree/lexorank.service';
import { DocumentPermissionGuard } from './document-permission.guard';
import { publicDocumentAst } from '../../common/public-document-ast';
import { SearchService } from '../search/search.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { CreateDocumentRequestDto } from './dto/create-document.dto';
import { DuplicateDocumentRequestDto } from './dto/duplicate-document.dto';
import { UpdateDocumentTitleRequestDto } from './dto/update-document-title.dto';
import { MoveDocumentRequestDto } from './dto/move-document.dto';
import {
  formatReviewAt,
  lockDocumentsForUpdate,
  lockWorkspaceForUpdate,
  parseReviewAtInput,
  resolveLiveShareContext,
  runInTransaction,
} from '../../common';

@Injectable()
export class DocumentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lexoRankService: LexoRankService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly searchService?: SearchService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  /** 创建新文档并生成初始版本快照（事务串行锁防并发重复 Rank）。 */
  async create(userId: string, dto: CreateDocumentRequestDto): Promise<DocumentDetailResponse> {
    const { workspaceId, parentId, title } = dto;

    await this.assertWorkspaceMemberWritable(workspaceId, userId);

    const docId = randomUUID();
    const targetParentId = parentId && parentId.trim() ? parentId.trim() : null;
    const docTitle = title && title.trim() ? title.trim() : '无标题';
    const contentAst = this.buildInitialContentAst(dto);
    const contentMd = astToMarkdown(contentAst);
    const currentVersion = 1;

    const createdDoc = await runInTransaction(this.prisma, async (tx) => {
      await lockWorkspaceForUpdate(tx, workspaceId);

      const treePath = await this.resolveCreateTreePath(tx, workspaceId, targetParentId, docId, userId);
      const rank = await this.resolveInitialRank(tx, workspaceId, targetParentId);

      const doc = await tx.document.create({
        data: {
          id: docId,
          workspaceId,
          parentId: targetParentId,
          treePath,
          rank,
          title: docTitle,
          icon: dto.icon || null,
          cover: dto.cover || null,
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

      await tx.documentCollabState?.create?.({
        data: {
          docId,
          collabRevision: randomUUID(),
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

    await this.auditService
      ?.recordLog({
        workspaceId,
        userId,
        docId: createdDoc.id,
        action: AuditAction.DOC_CREATE,
        details: {
          title: createdDoc.title,
          parentId: targetParentId,
          isRestricted: createdDoc.isRestricted,
        },
      })
      ?.catch?.(() => {});

    this.searchService?.syncDocument(createdDoc.id).catch(() => {});

    return this.mapToDetailResponse(createdDoc, effectivePermission);
  }

  /**
   * 复制单篇文档或整棵可见子树。严格裁剪无权后代，保留图标/封面/标签/受限白名单，并在单事务内生成新版本与协同状态。
   */
  async duplicate(
    docId: string,
    userId: string,
    dto: DuplicateDocumentRequestDto = {},
  ): Promise<DocumentDetailResponse> {
    const MAX_DUPLICATE_NODES = 100;
    const includeChildren = Boolean(dto?.includeChildren);
    const source = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!source || source.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    const sourcePerm = await this.permissionGuard.resolveEffectivePermission(source, { userId });
    if (sourcePerm === DocPermission.NONE) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    await this.assertWorkspaceMemberWritable(source.workspaceId, userId);

    const normalizedSourcePath = source.treePath && source.treePath.endsWith('/')
      ? source.treePath
      : `${source.treePath || `/${source.id}/`}/`;

    const result = await runInTransaction(this.prisma, async (tx) => {
      await lockWorkspaceForUpdate(tx, source.workspaceId);

      const latestSource = await tx.document.findUnique({ where: { id: docId } });
      if (!latestSource || latestSource.isDeleted) {
        throw new NotFoundException('文档不存在或已被删除');
      }

      const targetParentId = latestSource.parentId ?? null;
      const rootNewId = randomUUID();
      const rootTreePath = await this.resolveCreateTreePath(
        tx,
        latestSource.workspaceId,
        targetParentId,
        rootNewId,
        userId,
      );
      const rootRank = await this.resolveInitialRank(tx, latestSource.workspaceId, targetParentId);

      const candidates: any[] = [latestSource];
      if (includeChildren) {
        const rawDescendants = await tx.document.findMany({
          where: {
            workspaceId: latestSource.workspaceId,
            treePath: { startsWith: normalizedSourcePath },
            isDeleted: false,
            id: { not: latestSource.id },
          },
          orderBy: [{ treePath: 'asc' }, { rank: 'asc' }],
        });
        candidates.push(...rawDescendants);
      }

      // Breadth/depth-safe filtering: skip unauthorized nodes and any descendant whose parent was skipped.
      const depthOf = (p: string | null | undefined) => (p || '').split('/').filter(Boolean).length;
      const sorted = [
        latestSource,
        ...candidates.slice(1).sort((a, b) => depthOf(a.treePath) - depthOf(b.treePath)),
      ];

      const idMap = new Map<string, string>();
      const pathMap = new Map<string, string>();
      const nodesToCopy: any[] = [];
      for (const node of sorted) {
        if (node.id === latestSource.id) {
          idMap.set(node.id, rootNewId);
          pathMap.set(node.id, rootTreePath);
          nodesToCopy.push(node);
          continue;
        }
        if (!node.parentId || !idMap.has(node.parentId)) {
          continue;
        }
        const perm = await this.permissionGuard.resolveEffectivePermission(
          node,
          { userId },
          undefined,
          tx,
        );
        if (perm === DocPermission.NONE) {
          continue;
        }
        if (nodesToCopy.length >= MAX_DUPLICATE_NODES) {
          throw new BadRequestException(`单次最多复制 ${MAX_DUPLICATE_NODES} 篇页面，请拆分目录后重试`);
        }
        const newId = randomUUID();
        const parentNewPath = pathMap.get(node.parentId)!;
        idMap.set(node.id, newId);
        pathMap.set(node.id, `${parentNewPath}${newId}/`);
        nodesToCopy.push(node);
      }

      const sourceIds = nodesToCopy.map((n) => n.id);
      const allAcls = typeof tx.documentAcl?.findMany === 'function'
        ? await tx.documentAcl.findMany({
            where: { docId: { in: sourceIds } },
            select: { docId: true, userId: true, permission: true },
          })
        : [];
      const aclsByDoc = new Map<string, Array<{ userId: string; permission: string }>>();
      for (const acl of allAcls || []) {
        const list = aclsByDoc.get(acl.docId) ?? [];
        list.push({ userId: acl.userId, permission: acl.permission });
        aclsByDoc.set(acl.docId, list);
      }

      const allTags = typeof tx.relDocumentTag?.findMany === 'function'
        ? await tx.relDocumentTag.findMany({
            where: { docId: { in: sourceIds } },
            select: { docId: true, tagId: true },
          })
        : [];
      const tagsByDoc = new Map<string, string[]>();
      for (const rel of allTags || []) {
        const list = tagsByDoc.get(rel.docId) ?? [];
        if (rel.tagId && !list.includes(rel.tagId)) list.push(rel.tagId);
        tagsByDoc.set(rel.docId, list);
      }

      let createdRoot: any = null;
      const createdIds: string[] = [];
      for (const node of nodesToCopy) {
        const isRoot = node.id === latestSource.id;
        const newId = idMap.get(node.id)!;
        const newParentId = isRoot ? targetParentId : idMap.get(node.parentId)!;
        const newTreePath = pathMap.get(node.id)!;
        const newTitle = isRoot
          ? (dto?.title && dto.title.trim() ? dto.title.trim() : `${node.title || '无标题'} (副本)`)
          : (node.title || '无标题');
        const cleanAst = publicDocumentAst(node.contentAst);
        const contentAst = Object.keys(cleanAst).length > 0 ? cleanAst : { type: 'doc', content: [] };
        const contentMd = node.contentMd || astToMarkdown(contentAst);

        const created = await tx.document.create({
          data: {
            id: newId,
            workspaceId: node.workspaceId,
            parentId: newParentId,
            treePath: newTreePath,
            rank: isRoot ? rootRank : node.rank,
            title: newTitle,
            icon: node.icon ?? null,
            cover: node.cover ?? null,
            contentAst,
            contentMd,
            currentVersion: 1,
            isRestricted: Boolean(node.isRestricted),
            isLocked: false,
            lockedBy: null,
            isDeleted: false,
            createdBy: userId,
          },
        });
        if (isRoot) createdRoot = created;
        createdIds.push(newId);

        await tx.documentCollabState?.create?.({
          data: {
            docId: newId,
            collabRevision: randomUUID(),
          },
        });

        await tx.documentVersion.create({
          data: {
            docId: newId,
            versionNum: 1,
            title: newTitle,
            contentAst,
            contentMd,
            changeNote: `Duplicated from ${node.id}`,
            authorId: userId,
          },
        });

        if (node.isRestricted) {
          const entries = [...(aclsByDoc.get(node.id) ?? [])];
          if (!entries.some((e) => e.userId === userId)) {
            entries.push({ userId, permission: 'EDIT' });
          }
          for (const entry of entries) {
            await tx.documentAcl.create({
              data: { docId: newId, userId: entry.userId, permission: entry.permission },
            });
          }
        }

        const tagIds = tagsByDoc.get(node.id) ?? [];
        for (const tagId of tagIds) {
          await tx.relDocumentTag?.create?.({
            data: { docId: newId, tagId },
          });
        }
      }

      return { createdRoot, createdIds };
    });

    const effectivePermission = await this.permissionGuard.resolveEffectivePermission(
      result.createdRoot,
      { userId },
    );

    await this.auditService
      ?.recordLog({
        workspaceId: source.workspaceId,
        userId,
        docId: result.createdRoot.id,
        action: AuditAction.DOC_CREATE,
        details: {
          title: result.createdRoot.title,
          duplicatedFrom: source.id,
          includeChildren,
          createdDocIds: result.createdIds,
        },
      })
      ?.catch?.(() => {});

    if (this.searchService) {
      if (typeof (this.searchService as any).syncDocuments === 'function') {
        this.searchService.syncDocuments(result.createdIds).catch(() => {});
      } else {
        this.searchService.syncDocument(result.createdRoot.id).catch(() => {});
      }
    }

    return this.mapToDetailResponse(result.createdRoot, effectivePermission);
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
    tx: any,
    workspaceId: string,
    targetParentId: string | null,
    docId: string,
    userId: string,
  ): Promise<string> {
    if (!targetParentId) {
      return `/${docId}/`;
    }

    const parent = await tx.document.findUnique({
      where: { id: targetParentId },
    });
    if (!parent || parent.isDeleted) {
      throw new NotFoundException('父级页面不存在或已被删除');
    }
    if (parent.workspaceId !== workspaceId) {
      throw new BadRequestException('父页面不属于该工作空间');
    }

    const parentPerm = await this.permissionGuard.resolveEffectivePermission(
      parent,
      { userId },
      undefined,
      tx,
    );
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
    return dto.initialAst ? publicDocumentAst(dto.initialAst) : {
      type: 'doc',
      content: [],
    };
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
        icon: true,
        cover: true,
        treePath: true,
        rank: true,
        isRestricted: true,
        isLocked: true,
        lockedBy: true,
        lockedAt: true,
        lockReason: true,
        reviewAt: true,
        createdBy: true,
        contentAst: true,
        tags: {
          include: {
            tag: true,
          },
        },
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
    if (membershipRole === UserRole.OWNER || docs.length === 0) {
      return docs;
    }

    const restrictedDocs = docs.filter((d) => d.isRestricted);
    const allDocIds = docs.map((d) => d.id);
    const acls =
      typeof this.prisma.documentAcl?.findMany === 'function'
        ? await this.prisma.documentAcl.findMany({
            where: {
              docId: { in: allDocIds },
              userId,
            },
          })
        : [];

    const aclEntries = (acls || []).map((a: any) => ({
      docId: a.docId,
      userId: a.userId ?? userId,
      permission: a.permission,
    }));

    return docs.filter((doc) => {
      const access = resolveDocumentAccess({
        doc,
        ancestors: restrictedDocs,
        workspaceMember: { role: membershipRole },
        aclEntries,
        userId,
      });
      return access.permission !== DocPermission.NONE;
    });
  }

  private buildTreeHierarchy(visibleDocs: any[]): DocumentTreeNode[] {
    const nodeMap = new Map<string, DocumentTreeNode>();
    const rootNodes: DocumentTreeNode[] = [];

    for (const doc of visibleDocs) {
      const legacyMeta = (doc.contentAst as any)?.meta;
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
        lockedAt: doc.lockedAt ? (typeof doc.lockedAt.toISOString === 'function' ? doc.lockedAt.toISOString() : String(doc.lockedAt)) : null,
        lockReason: doc.lockReason ?? null,
        reviewAt: formatReviewAt(doc.reviewAt),
        icon: doc.icon ?? legacyMeta?.icon ?? null,
        cover: doc.cover ?? legacyMeta?.cover ?? null,
        tags: Array.isArray(doc.tags)
          ? doc.tags.map((rel: any) => ({
              id: rel.tag.id,
              workspaceId: rel.tag.workspaceId,
              name: rel.tag.name,
              color: rel.tag.color,
              createdAt: typeof rel.tag.createdAt?.toISOString === 'function' ? rel.tag.createdAt.toISOString() : String(rel.tag.createdAt),
            }))
          : undefined,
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

  /** 获取单篇文档详情及有效权限。外链访问免登录，内部无权统一 404 防探测。 */
  async findById(
    docId: string,
    userId: string,
    sharePayload?: { docId: string; permission: string; allowExport?: boolean; [key: string]: any },
  ): Promise<DocumentDetailResponse> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
      include: {
        collabState: true,
        locker: { select: { username: true } },
        tags: { include: { tag: true } },
      },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    const liveShare = sharePayload
      ? await resolveLiveShareContext(this.prisma, sharePayload)
      : undefined;
    if (sharePayload && !liveShare) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    const permission = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
      liveShare?.shareContext,
    );
    if (permission === DocPermission.NONE) {
      // 无权限时统一抛 NotFound，避免响应差异暴露文档 ID 存在性
      throw new NotFoundException('文档不存在或已被删除');
    }

    return this.mapToDetailResponse(doc, permission);
  }

  /** 更新文档标题。他人锁定中或无编辑权限时拦截，无权访问统一 404。 */
  async updateTitle(
    docId: string,
    userId: string,
    dto: UpdateDocumentTitleRequestDto,
  ): Promise<DocumentDetailResponse> {
    const title = dto.title?.trim();
    if (!title) {
      throw new BadRequestException('文档标题不能为空');
    }

    const result = await runInTransaction(this.prisma, async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);

      const doc = await tx.document.findUnique({
        where: { id: docId },
        include: {
          collabState: true,
          locker: { select: { username: true } },
          tags: { include: { tag: true } },
        },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档不存在或已被删除');
      }

      const permission = await this.permissionGuard.resolveEffectivePermission(
        doc,
        { userId },
        undefined,
        tx,
      );
      if (permission === DocPermission.NONE) {
        throw new NotFoundException('文档不存在或已被删除');
      }
      if (!isAtLeastEdit(permission)) {
        throw new ForbiddenException('只读权限无法修改文档标题');
      }

      this.permissionGuard.assertUnlocked(doc);

      const updated = await tx.document.update({
        where: { id: docId },
        data: { title },
        include: {
          collabState: true,
          locker: { select: { username: true } },
          tags: { include: { tag: true } },
        },
      });
      return { updated, permission, workspaceId: doc.workspaceId, oldTitle: doc.title };
    });

    await this.auditService
      ?.recordLog({
        workspaceId: result.workspaceId,
        userId,
        docId,
        action: AuditAction.DOC_TITLE_UPDATE,
        details: { oldTitle: result.oldTitle, newTitle: title },
      })
      ?.catch?.(() => {});

    this.searchService?.syncDocument(docId).catch(() => {});

    return this.mapToDetailResponse(result.updated, result.permission);
  }

  /** 跨级迁移文档位置，在单事务锁内完成防环、定稿锁、重排与物化路径更新。 */
  async move(
    docId: string,
    userId: string,
    dto: MoveDocumentRequestDto,
  ): Promise<DocumentDetailResponse> {
    const { doc, membershipRole } = await this.assertDocumentAccessible(docId, userId);

    const targetParentId =
      dto.targetParentId && dto.targetParentId.trim() ? dto.targetParentId.trim() : null;

    const updatedDoc = await runInTransaction(this.prisma, async (tx) => {
      await lockWorkspaceForUpdate(tx, doc.workspaceId);
      await lockDocumentsForUpdate(tx, [docId, ...(targetParentId ? [targetParentId] : [])]);

      const freshDoc = await tx.document.findUnique({
        where: { id: docId },
        include: {
          collabState: true,
          locker: { select: { username: true } },
          tags: { include: { tag: true } },
        },
      });
      if (!freshDoc || freshDoc.isDeleted) {
        throw new NotFoundException('文档不存在或已被删除');
      }

      const targetParent = await this.validateMoveTargetParent(
        tx,
        freshDoc,
        targetParentId,
        userId,
        membershipRole,
      );

      const oldTreePath =
        freshDoc.treePath && freshDoc.treePath.startsWith('/')
          ? freshDoc.treePath.endsWith('/')
            ? freshDoc.treePath
            : `${freshDoc.treePath}/`
          : `/${docId}/`;

      // 锁定待迁移子树，避免移动过程中子孙节点被并发加锁
      const subtreeRows = await tx.document.findMany({
        where: {
          workspaceId: freshDoc.workspaceId,
          treePath: { startsWith: oldTreePath },
        },
        select: { id: true },
      });
      await lockDocumentsForUpdate(tx, [
        docId,
        ...(targetParentId ? [targetParentId] : []),
        ...(subtreeRows || []).map((row: any) => row.id),
      ]);

      await this.assertDocumentAndSubtreeUnlocked(tx, freshDoc, oldTreePath);

      const parentPath = targetParent
        ? targetParent.treePath.endsWith('/')
          ? targetParent.treePath
          : `${targetParent.treePath}/`
        : '/';
      const newTreePath = targetParent ? `${parentPath}${docId}/` : `/${docId}/`;

      // 若节点将脱离原受限祖先边界，必须由边界 ACL 管理者显式放行；
      // 放行后节点自身转为受限并复制边界白名单，避免“移出即解密”。
      const inheritance = await this.permissionGuard.findRestrictedInheritance(
        freshDoc,
        tx,
      );
      const boundaryPath = inheritance
        ? inheritance.boundary.treePath.endsWith('/')
          ? inheritance.boundary.treePath
          : `${inheritance.boundary.treePath}/`
        : null;
      const targetInsideBoundary = Boolean(
        inheritance &&
          targetParent &&
          boundaryPath &&
          (targetParent.treePath.endsWith('/')
            ? targetParent.treePath
            : `${targetParent.treePath}/`
          ).startsWith(boundaryPath),
      );

      let restrictionApplied = false;
      // 已经是独立受限边界的节点保留自己的（更窄的）白名单；否则从外层边界
      // 移出时会被外层白名单覆盖，可能意外放宽子文档权限。
      if (inheritance && !targetInsideBoundary && !freshDoc.isRestricted) {
        const boundaryPermission = await this.permissionGuard.resolveEffectivePermission(
          inheritance.boundaryId,
          { userId },
          undefined,
          tx,
        );
        if (
          !canManageDocumentAcls(
            boundaryPermission,
            inheritance.boundary.createdBy,
            userId,
            false,
          )
        ) {
          throw new ForbiddenException(
            '仅受限边界的管理者可将文档移出该受限范围',
          );
        }
        await this.permissionGuard.applyRestrictedInheritance(
          tx,
          freshDoc.id,
          inheritance,
          { replaceAcls: true },
        );
        restrictionApplied = true;
      }

      const moved = await this.executeMoveTransaction(
        tx,
        freshDoc,
        targetParentId,
        newTreePath,
        oldTreePath,
        dto,
      );

      const targetInsideRestricted = Boolean(
        targetParent && (await this.permissionGuard.hasRestrictedBoundary(targetParent, tx)),
      );

      // 节点转为受限或移入受限子树后，原有外链不能再绕过边界（防止日后移出时休眠外链复活）
      if (
        (restrictionApplied || freshDoc.isRestricted || targetInsideRestricted) &&
        typeof tx.documentShare?.deleteMany === 'function'
      ) {
        await tx.documentShare.deleteMany({
          where: { docId: { in: moved.movedIds } },
        });
      }

      return { ...moved, restrictionApplied };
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
        action: AuditAction.DOC_MOVE,
        details: {
          targetParentId,
          movedIds: updatedDoc.movedIds,
        },
      })
      ?.catch?.(() => {});

    this.searchService?.syncDocuments(updatedDoc.movedIds).catch(() => {});
    this.redis
      ?.publish(
        'channel:doc:acl_changed',
        JSON.stringify({ docId, affectedDocIds: updatedDoc.movedIds }),
      )
      ?.catch?.(() => {});

    return this.mapToDetailResponse(updatedDoc.current, effectivePermission);
  }

  private async assertDocumentAccessible(docId: string, userId: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
      include: {
        collabState: true,
        locker: { select: { username: true } },
        tags: { include: { tag: true } },
      },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档不存在或已被删除');
    }

    const currentPerm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (currentPerm === DocPermission.NONE) {
      throw new NotFoundException('文档不存在或已被删除');
    }
    if (!isAtLeastEdit(currentPerm)) {
      throw new ForbiddenException('只读权限无法移动文档');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: doc.workspaceId,
          userId,
        },
      },
    });

    return { doc, membershipRole: membership?.role || '' };
  }

  private async validateMoveTargetParent(
    tx: any,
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

    const targetParent = await tx.document.findUnique({
      where: { id: targetParentId },
    });
    if (!targetParent || targetParent.isDeleted) {
      throw new NotFoundException('目标父级页面不存在或已被删除');
    }

    if (targetParent.workspaceId !== doc.workspaceId) {
      throw new BadRequestException('目标父页面不属于该工作空间');
    }

    this.lexoRankService.validateCycle(doc.id, targetParent.treePath);

    const targetParentPerm = await this.permissionGuard.resolveEffectivePermission(
      targetParent,
      { userId },
      undefined,
      tx,
    );
    if (targetParentPerm === DocPermission.NONE) {
      throw new NotFoundException('目标父级页面不存在或已被删除');
    }
    if (targetParentPerm === DocPermission.READ) {
      throw new ForbiddenException('缺少目标父页面的编辑权限，无法移入');
    }

    return targetParent;
  }

  private async assertDocumentAndSubtreeUnlocked(tx: any, doc: any, oldTreePath: string) {
    this.permissionGuard.assertUnlocked(doc);

    const subtreeDocs = await tx.document.findMany({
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

    if (subtreeDocs.some((d: any) => d.isLocked)) {
      throw new ForbiddenException('当前文档或其子孙节点处于定稿锁定状态，禁止移动');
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
      include: {
        collabState: true,
        locker: { select: { username: true } },
        tags: { include: { tag: true } },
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

    const normalizedOldPath = oldTreePath.endsWith('/') ? oldTreePath : `${oldTreePath}/`;
    const normalizedNewPath = newTreePath.endsWith('/') ? newTreePath : `${newTreePath}/`;

    const descendants = await tx.document.findMany({
      where: {
        workspaceId: doc.workspaceId,
        treePath: {
          startsWith: normalizedOldPath,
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

    if (descendants.length === 0) {
      return [];
    }

    // Subtree prefix homomorphism: single atomic O(1) SQL round-trip on PostgreSQL.
    if (typeof tx?.$executeRaw === 'function') {
      const escapedPrefix = normalizedOldPath.replace(/[\\%_]/g, '\\$&');
      const likePattern = `${escapedPrefix}%`;
      await tx.$executeRaw`
        UPDATE "document"
        SET "tree_path" = ${normalizedNewPath} || substring("tree_path" FROM ${normalizedOldPath.length + 1}::int)
        WHERE "workspace_id" = ${doc.workspaceId}
          AND "id" <> ${doc.id}
          AND "tree_path" LIKE ${likePattern} ESCAPE '\'
      `;
      return descendants.map((d: any) => d.id);
    }

    for (const descendant of descendants) {
      const suffix = descendant.treePath.slice(normalizedOldPath.length);
      const replacedPath = `${normalizedNewPath}${suffix}`;
      await tx.document.update({
        where: { id: descendant.id },
        data: {
          treePath: replacedPath,
        },
      });
    }

    return descendants.map((d: any) => d.id);
  }

  private mapToDetailResponse(doc: any, permission: DocPermission): DocumentDetailResponse {
    const legacyMeta = (doc.contentAst as any)?.meta;
    return {
      id: doc.id,
      workspaceId: doc.workspaceId,
      parentId: doc.parentId,
      treePath: doc.treePath,
      rank: doc.rank,
      title: doc.title,
      contentAst: publicDocumentAst(doc.contentAst),
      collabRevision: doc.collabState?.collabRevision || (doc.contentAst as any)?._syncnoteResetId || 'initial',
      contentMd: doc.contentMd,
      currentVersion: doc.currentVersion,
      isRestricted: doc.isRestricted,
      isLocked: doc.isLocked,
      lockedBy: doc.lockedBy,
      lockedByName: doc.locker?.username ?? null,
      lockedAt: doc.lockedAt ? (typeof doc.lockedAt.toISOString === 'function' ? doc.lockedAt.toISOString() : String(doc.lockedAt)) : null,
      lockReason: doc.lockReason ?? null,
      reviewAt: formatReviewAt(doc.reviewAt),
      isDeleted: doc.isDeleted,
      createdBy: doc.createdBy,
      effectivePermission: permission,
      icon: 'icon' in doc && doc.icon !== undefined ? doc.icon : (legacyMeta?.icon ?? null),
      cover: 'cover' in doc && doc.cover !== undefined ? doc.cover : (legacyMeta?.cover ?? null),
      tags: Array.isArray(doc.tags)
        ? doc.tags.map((rel: any) => ({
            id: rel.tag.id,
            workspaceId: rel.tag.workspaceId,
            name: rel.tag.name,
            color: rel.tag.color,
            createdAt: typeof rel.tag.createdAt?.toISOString === 'function' ? rel.tag.createdAt.toISOString() : String(rel.tag.createdAt),
          }))
        : undefined,
      createdAt: typeof doc.createdAt?.toISOString === 'function' ? doc.createdAt.toISOString() : String(doc.createdAt),
      updatedAt: typeof doc.updatedAt?.toISOString === 'function' ? doc.updatedAt.toISOString() : String(doc.updatedAt),
    };
  }

  /** 更新文档图标、封面、复审周期等元数据。 */
  async updateDocumentMeta(
    docId: string,
    userId: string,
    meta: UpdateDocumentMetaDto,
    sharePayload?: any,
  ): Promise<DocumentDetailResponse> {
    const parsedReviewAt = parseReviewAtInput(meta.reviewAt);

    const result = await runInTransaction(this.prisma, async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);

      const doc = await tx.document.findUnique({
        where: { id: docId },
        include: {
          collabState: true,
          locker: { select: { username: true } },
          tags: { include: { tag: true } },
        },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }

      const permission = await this.permissionGuard.resolveEffectivePermission(
        doc,
        userId ? { userId } : undefined,
        sharePayload,
        tx,
      );

      if (permission === DocPermission.NONE) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }
      if (!isAtLeastEdit(permission)) {
        throw new ForbiddenException('没有该文档的编辑权限');
      }

      this.permissionGuard.assertUnlocked(doc);

      const cleanedAst =
        doc.contentAst && typeof doc.contentAst === 'object'
          ? { ...(doc.contentAst as Record<string, any>) }
          : undefined;
      if (cleanedAst?.meta) {
        const nextLegacyMeta = { ...cleanedAst.meta };
        if (meta.icon !== undefined) delete nextLegacyMeta.icon;
        if (meta.cover !== undefined) delete nextLegacyMeta.cover;
        if (Object.keys(nextLegacyMeta).length === 0) {
          delete cleanedAst.meta;
        } else {
          cleanedAst.meta = nextLegacyMeta;
        }
      }

      const updatedDoc = await tx.document.update({
        where: { id: docId },
        data: {
          ...(meta.icon !== undefined && { icon: meta.icon || null }),
          ...(meta.cover !== undefined && { cover: meta.cover || null }),
          ...(parsedReviewAt !== undefined && { reviewAt: parsedReviewAt }),
          ...(cleanedAst && { contentAst: cleanedAst }),
        },
        include: {
          collabState: true,
          locker: { select: { username: true } },
          tags: { include: { tag: true } },
        },
      });

      return { updatedDoc, permission, workspaceId: doc.workspaceId };
    });

    await this.auditService
      ?.recordLog({
        workspaceId: result.workspaceId,
        userId,
        docId,
        action: AuditAction.DOC_META_UPDATE,
        details: {
          icon: meta.icon,
          cover: meta.cover !== undefined ? '[updated]' : undefined,
          ...(parsedReviewAt !== undefined && {
            reviewAt: parsedReviewAt ? parsedReviewAt.toISOString() : null,
          }),
        },
      })
      ?.catch?.(() => {});

    this.searchService?.syncDocument(docId).catch(() => {});

    return this.mapToDetailResponse(result.updatedDoc, result.permission);
  }

  async getAcls(
    docId: string,
    userId: string,
  ): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
      include: {
        collabState: true,
        locker: { select: { username: true } },
        tags: { include: { tag: true } },
      },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const permission = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (!isAtLeastEdit(permission)) {
      throw new ForbiddenException('只读成员无权查看文档权限白名单');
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
      include: {
        collabState: true,
        locker: { select: { username: true } },
        tags: { include: { tag: true } },
      },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const permission = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (!canManageDocumentAcls(permission, doc.createdBy, userId, false)) {
      throw new ForbiddenException('仅管理员或文档所有者可配置权限门控');
    }

    const normalizedWhitelist: Array<{ userId: string; permission: 'READ' | 'EDIT' }> = [];
    const seenUsers = new Set<string>();
    for (const entry of dto.whitelist || []) {
      const targetUserId = entry.userId?.trim();
      if (!targetUserId || seenUsers.has(targetUserId)) continue;
      seenUsers.add(targetUserId);
      normalizedWhitelist.push({
        userId: targetUserId,
        permission: entry.permission?.toUpperCase() === 'EDIT' ? 'EDIT' : 'READ',
      });
    }

    if (normalizedWhitelist.length > 0) {
      const targetIds = normalizedWhitelist.map((w) => w.userId);
      let validUserIds = new Set<string>();
      if (typeof (this.prisma.workspaceMember as any)?.findMany === 'function') {
        const members = await (this.prisma.workspaceMember as any).findMany({
          where: {
            workspaceId: doc.workspaceId,
            userId: { in: targetIds },
          },
          select: { userId: true },
        });
        validUserIds = new Set((members || []).map((m: any) => m.userId));
      } else {
        for (const targetId of targetIds) {
          const member = await this.prisma.workspaceMember.findUnique({
            where: {
              workspaceId_userId: {
                workspaceId: doc.workspaceId,
                userId: targetId,
              },
            },
          });
          if (member) validUserIds.add(targetId);
        }
      }
      const outsider = targetIds.find((id) => !validUserIds.has(id));
      if (outsider) {
        throw new BadRequestException('白名单中存在非当前工作空间成员的用户');
      }
    }

    if (
      dto.isRestricted &&
      permission !== DocPermission.OWNER &&
      !normalizedWhitelist.some((entry) => entry.userId === userId)
    ) {
      normalizedWhitelist.push({ userId, permission: 'EDIT' });
    }

    const normalizedTreePath =
      doc.treePath && doc.treePath.endsWith('/') ? doc.treePath : `${doc.treePath}/`;

    const syncDocIds = await runInTransaction(this.prisma, async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);

      const freshDoc = await tx.document.findUnique({
        where: { id: docId },
        select: { id: true, isDeleted: true, isLocked: true },
      });
      if (!freshDoc || freshDoc.isDeleted) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }
      this.permissionGuard.assertUnlocked(freshDoc);

      await tx.document.update({
        where: { id: docId },
        data: { isRestricted: dto.isRestricted },
      });

      await tx.documentAcl.deleteMany({
        where: { docId },
      });

      if (normalizedWhitelist.length > 0) {
        await tx.documentAcl.createMany({
          data: normalizedWhitelist.map((w) => ({
            docId,
            userId: w.userId,
            permission: w.permission,
          })),
        });
      }

      const treeDocs = await tx.document.findMany({
        where: {
          workspaceId: doc.workspaceId,
          treePath: {
            startsWith: normalizedTreePath,
          },
          isDeleted: false,
        },
        select: { id: true },
      });
      const affectedIds = (treeDocs || []).map((d: any) => d.id);
      if (!affectedIds.includes(docId)) {
        affectedIds.push(docId);
      }

      // 受限页面及其隔离子树禁用公开外链，开启受限时立即清除历史外链凭据
      if (dto.isRestricted && typeof tx.documentShare?.deleteMany === 'function') {
        await tx.documentShare.deleteMany({
          where: { docId: { in: affectedIds } },
        });
      }

      return affectedIds;
    });

    await this.auditService
      ?.recordLog({
        workspaceId: doc.workspaceId,
        userId,
        docId,
        action: AuditAction.ACL_CHANGE,
        details: {
          isRestricted: dto.isRestricted,
          whitelistCount: normalizedWhitelist.length,
        },
      })
      ?.catch?.(() => {});

    this.searchService?.syncDocuments(syncDocIds).catch(() => {});
    this.redis
      ?.publish('channel:doc:acl_changed', JSON.stringify({ docId, affectedDocIds: syncDocIds }))
      ?.catch?.(() => {});

    return this.getAcls(docId, userId);
  }
}
