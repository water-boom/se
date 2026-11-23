import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import {
  CreateVersionSnapshotDto,
  DocPermission,
  DocumentVersionDetail,
  DocumentVersionSummary,
  VersionDiffResult,
} from '@syncnote/shared';
import { myersDiff } from './myers-diff';
import { publicDocumentAst } from '../../common/public-document-ast';
import { randomUUID } from 'crypto';

@Injectable()
export class VersionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  private async authorize(docId: string, userId: string, edit = false): Promise<void> {
    const permission = await this.permissionGuard.resolveEffectivePermission(
      docId,
      userId ? { userId } : undefined,
    );
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (edit && ![DocPermission.EDIT, DocPermission.ADMIN, DocPermission.OWNER].includes(permission)) {
      throw new ForbiddenException('需要文档编辑权限才能管理版本');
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

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { username: true } });
    const snapshot = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM document WHERE id = ${docId} FOR UPDATE`;
      const current = await tx.document.findUnique({ where: { id: docId } });
      if (!current || current.isDeleted) throw new NotFoundException('文档不存在');
      const nextVersionNum = current.currentVersion + 1;
      const created = await tx.documentVersion.create({ data: {
        docId, versionNum: nextVersionNum, title: current.title,
        contentAst: (current.contentAst as any) || { type: 'doc', content: [] },
        contentMd: current.contentMd || '', changeNote: dto.changeNote || null, authorId: userId,
      } });
      await tx.document.update({ where: { id: docId }, data: { currentVersion: nextVersionNum } });
      return created;
    });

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

  /** 获取文档的历史版本列表。 */
  async getVersions(docId: string, userId: string): Promise<DocumentVersionSummary[]> {
    await this.authorize(docId, userId);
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

  /** 获取指定历史版本的快照详情。 */
  async getVersionDetail(
    docId: string,
    vId: string,
    userId: string,
  ): Promise<DocumentVersionDetail> {
    await this.authorize(docId, userId);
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

  /** 计算两历史版本间的 Myers Diff 文本差异。 */
  async diffVersions(
    docId: string,
    baseVersionNum: number,
    targetVersionNum: number,
    userId: string,
  ): Promise<VersionDiffResult> {
    await this.authorize(docId, userId);
    const base = await this.prisma.documentVersion.findUnique({
      where: {
        docId_versionNum: {
          docId,
          versionNum: baseVersionNum,
        },
      },
    });

    const target = await this.prisma.documentVersion.findUnique({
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

    const diffChunks = myersDiff(base.contentMd, target.contentMd);

    return {
      baseVersion: baseVersionNum,
      targetVersion: targetVersionNum,
      diffChunks,
    };
  }

  /** 前向追加恢复历史版本。单调递增生成新版本快照，保留中间历史记录。 */
  async restoreVersion(
    docId: string,
    vId: string,
    userId: string,
  ): Promise<{ newVersion: number }> {
    await this.authorize(docId, userId, true);
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    if (doc.isLocked && doc.lockedBy !== userId) {
      throw new ForbiddenException('文档处于锁定状态，禁止回滚');
    }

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

    const nextVersionNum = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM document WHERE id = ${docId} FOR UPDATE`;
      const current = await tx.document.findUnique({ where: { id: docId } });
      if (!current || current.isDeleted) throw new NotFoundException('文档不存在');
      if (current.isLocked && current.lockedBy !== userId) throw new ForbiddenException('文档处于锁定状态，禁止回滚');
      const versionNum = current.currentVersion + 1;
      const restoredAst = { ...(snapshot.contentAst as Record<string, any>), _syncnoteResetId: randomUUID() };
      await tx.document.update({ where: { id: docId }, data: {
        contentAst: restoredAst, contentMd: snapshot.contentMd, currentVersion: versionNum,
      } });
      await tx.documentVersion.create({ data: {
        docId, versionNum, title: current.title, contentAst: snapshot.contentAst as any,
        contentMd: snapshot.contentMd, changeNote: `回滚自历史版本 V${snapshot.versionNum}`, authorId: userId,
      } });
      return versionNum;
    });

    // 广播重置信令通知网关与客户端重载协同文档
    await this.redis.publish(
      'channel:doc:reset',
      JSON.stringify({
        type: 'VERSION_RESTORED_RESET',
        docId,
        newVersion: nextVersionNum,
      }),
    );

    return { newVersion: nextVersionNum };
  }
}
