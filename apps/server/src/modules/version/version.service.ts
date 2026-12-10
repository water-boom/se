import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { AuditService } from '../audit/audit.service';
import { SearchService } from '../search/search.service';
import {
  AuditAction,
  CreateVersionSnapshotDto,
  DocPermission,
  DocumentVersionDetail,
  DocumentVersionSummary,
  VersionDiffResult,
  isAtLeastEdit,
} from '@syncnote/shared';
import { myersDiff } from './myers-diff';
import { publicDocumentAst } from '../../common/public-document-ast';
import { lockDocumentsForUpdate, runInTransaction } from '../../common';
import { randomUUID } from 'crypto';

@Injectable()
export class VersionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly auditService?: AuditService,
    @Optional() private readonly searchService?: SearchService,
  ) {}

  private async authorize(docId: string, userId: string, edit = true): Promise<void> {
    const permission = await this.permissionGuard.resolveEffectivePermission(
      docId,
      userId ? { userId } : undefined,
    );
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (edit && !isAtLeastEdit(permission)) {
      throw new ForbiddenException('需要文档编辑权限才能访问或管理版本历史');
    }
  }

  /** 手动创建文档版本快照。 */
  async createSnapshot(
    docId: string,
    userId: string,
    dto: CreateVersionSnapshotDto,
  ): Promise<DocumentVersionSummary> {
    await this.authorize(docId, userId, true);
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true },
    });
    const snapshot = await runInTransaction(this.prisma, async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);
      const current = await tx.document.findUnique({ where: { id: docId } });
      if (!current || current.isDeleted) throw new NotFoundException('文档不存在');
      const nextVersionNum = current.currentVersion + 1;
      const cleanAst = publicDocumentAst(current.contentAst);
      const created = await tx.documentVersion.create({
        data: {
          docId,
          versionNum: nextVersionNum,
          title: current.title,
          contentAst: Object.keys(cleanAst).length > 0 ? cleanAst : { type: 'doc', content: [] },
          contentMd: current.contentMd || '',
          changeNote: dto.changeNote || null,
          authorId: userId,
        },
      });
      await tx.document.update({
        where: { id: docId },
        data: { currentVersion: nextVersionNum },
      });
      return created;
    });

    await this.auditService
      ?.recordLog({
        workspaceId: doc.workspaceId,
        userId,
        docId,
        action: AuditAction.VERSION_CREATE,
        details: { versionNum: snapshot.versionNum, changeNote: snapshot.changeNote },
      })
      ?.catch?.(() => {});

    return {
      id: snapshot.id,
      docId: snapshot.docId,
      versionNum: snapshot.versionNum,
      title: snapshot.title,
      changeNote: snapshot.changeNote,
      authorId: snapshot.authorId,
      authorName: user?.username || '未知作者',
      createdAt: snapshot.createdAt.toISOString(),
    };
  }

  /** 获取文档的历史版本列表（仅内部编辑及以上成员可见）。 */
  async getVersions(docId: string, userId: string): Promise<DocumentVersionSummary[]> {
    await this.authorize(docId, userId, true);
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const versions = await this.prisma.documentVersion.findMany({
      where: { docId },
      orderBy: { versionNum: 'desc' },
      include: {
        author: {
          select: { username: true },
        },
      },
    });

    return versions.map((v) => ({
      id: v.id,
      docId: v.docId,
      versionNum: v.versionNum,
      title: v.title,
      changeNote: v.changeNote,
      authorId: v.authorId,
      authorName: v.author?.username || '未知作者',
      createdAt: v.createdAt.toISOString(),
    }));
  }

  /** 获取指定历史版本的快照详情（仅内部编辑及以上成员可见）。 */
  async getVersionDetail(
    docId: string,
    vId: string,
    userId: string,
  ): Promise<DocumentVersionDetail> {
    await this.authorize(docId, userId, true);
    const isNum = !isNaN(Number(vId));
    const version = await this.prisma.documentVersion.findFirst({
      where: {
        docId,
        ...(isNum ? { versionNum: Number(vId) } : { id: vId }),
      },
      include: {
        author: {
          select: { username: true },
        },
      },
    });

    if (!version) {
      throw new NotFoundException('指定历史版本不存在');
    }

    return {
      id: version.id,
      docId: version.docId,
      versionNum: version.versionNum,
      title: version.title,
      changeNote: version.changeNote,
      authorId: version.authorId,
      authorName: version.author?.username || '未知作者',
      contentAst: publicDocumentAst(version.contentAst),
      contentMd: version.contentMd,
      createdAt: version.createdAt.toISOString(),
    };
  }

  /** 计算两历史版本间的 Myers Diff 文本差异（仅内部编辑及以上成员可见）。 */
  async diffVersions(
    docId: string,
    baseVersionNum: number,
    targetVersionNum: number | 'current',
    userId: string,
  ): Promise<VersionDiffResult> {
    await this.authorize(docId, userId, true);
    const base = await this.prisma.documentVersion.findUnique({
      where: {
        docId_versionNum: {
          docId,
          versionNum: baseVersionNum,
        },
      },
    });

    const target = targetVersionNum === 'current'
      ? await this.prisma.document.findUnique({ where: { id: docId }, select: { contentMd: true } })
      : await this.prisma.documentVersion.findUnique({
      where: {
        docId_versionNum: {
          docId,
          versionNum: targetVersionNum,
        },
      },
    });

    if (!base || !target) {
      throw new NotFoundException('用于对比的基础版本或目标版本不存在');
    }

    const diffChunks = myersDiff(base.contentMd ?? '', target.contentMd ?? '');

    return {
      baseVersion: baseVersionNum,
      targetVersion: targetVersionNum,
      diffChunks,
    };
  }

  /**
   * 前向追加恢复历史版本：
   * 1. 若存在未入库快照的当前修改，先自动备份当前态快照；
   * 2. 追加生成单调递增版本 Vn+1；
   * 3. 更新 document_collab_state.collabRevision 并清除旧 yjsState，广播热重置。
   */
  async restoreVersion(
    docId: string,
    vId: string,
    userId: string,
  ): Promise<{ newVersion: number; collabRevision: string }> {
    await this.authorize(docId, userId, true);
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    this.permissionGuard.assertUnlocked(doc);

    const isNum = !isNaN(Number(vId));
    const snapshot = await this.prisma.documentVersion.findFirst({
      where: {
        docId,
        ...(isNum ? { versionNum: Number(vId) } : { id: vId }),
      },
    });

    if (!snapshot) {
      throw new NotFoundException('历史版本不存在');
    }

    const nextCollabRevision = randomUUID();
    const cleanTargetAst = publicDocumentAst(snapshot.contentAst);
    const targetAstPayload =
      Object.keys(cleanTargetAst).length > 0 ? cleanTargetAst : { type: 'doc', content: [] };

    const nextVersionNum = await runInTransaction(this.prisma, async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);
      const current = await tx.document.findUnique({ where: { id: docId } });
      if (!current || current.isDeleted) throw new NotFoundException('文档不存在');
      this.permissionGuard.assertUnlocked(current);

      let workingVersion = current.currentVersion;
      const existingVersions = await tx.documentVersion.findMany({
        where: { docId },
        orderBy: { versionNum: 'desc' },
      });
      const latestSnapshot = existingVersions[0];

      const currentCleanAst = publicDocumentAst(current.contentAst);
      const hasUnsnapshottedEdits =
        !latestSnapshot ||
        (current.title || '') !== (latestSnapshot.title || '') ||
        (current.contentMd || '') !== (latestSnapshot.contentMd || '') ||
        JSON.stringify(currentCleanAst) !==
          JSON.stringify(publicDocumentAst(latestSnapshot.contentAst));

      if (hasUnsnapshottedEdits) {
        workingVersion += 1;
        await tx.documentVersion.create({
          data: {
            docId,
            versionNum: workingVersion,
            title: current.title,
            contentAst:
              Object.keys(currentCleanAst).length > 0
                ? currentCleanAst
                : { type: 'doc', content: [] },
            contentMd: current.contentMd || '',
            changeNote: `恢复至 V${snapshot.versionNum} 前自动备份`,
            authorId: userId,
          },
        });
      }

      const restoredTitle = snapshot.title || current.title;
      const restoredVersionNum = workingVersion + 1;
      await tx.document.update({
        where: { id: docId },
        data: {
          title: restoredTitle,
          contentAst: targetAstPayload,
          contentMd: snapshot.contentMd,
          currentVersion: restoredVersionNum,
        },
      });

      await tx.documentCollabState?.upsert?.({
        where: { docId },
        create: {
          docId,
          yjsState: null,
          collabRevision: nextCollabRevision,
        },
        update: {
          yjsState: null,
          collabRevision: nextCollabRevision,
        },
      });

      await tx.documentVersion.create({
        data: {
          docId,
          versionNum: restoredVersionNum,
          title: restoredTitle,
          contentAst: targetAstPayload,
          contentMd: snapshot.contentMd,
          changeNote: `回滚自历史版本 V${snapshot.versionNum}`,
          authorId: userId,
        },
      });
      return restoredVersionNum;
    });

    await this.redis.publish(
      'channel:doc:reset',
      JSON.stringify({
        type: 'VERSION_RESTORED_RESET',
        docId,
        newVersion: nextVersionNum,
        collabRevision: nextCollabRevision,
      }),
    );

    this.searchService?.syncDocument(docId)?.catch?.(() => {});
    await this.auditService
      ?.recordLog({
        workspaceId: doc.workspaceId,
        userId,
        docId,
        action: AuditAction.VERSION_RESTORE,
        details: { restoredFromVersion: snapshot.versionNum, newVersion: nextVersionNum },
      })
      ?.catch?.(() => {});

    return { newVersion: nextVersionNum, collabRevision: nextCollabRevision };
  }
}
