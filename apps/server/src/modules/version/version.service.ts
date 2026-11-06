import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import {
  CreateVersionSnapshotDto,
  DocPermission,
  DocumentVersionDetail,
  DocumentVersionSummary,
  VersionDiffResult,
} from '@syncnote/shared';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { myersDiff } from './myers-diff';

@Injectable()
export class VersionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  /**
   * 手动里程碑快照打点 (API-39)
   */
  async createSnapshot(
    docId: string,
    userId: string,
    dto: CreateVersionSnapshotDto,
  ): Promise<DocumentVersionSummary> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const perm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (perm === DocPermission.READ) {
      throw new ForbiddenException('只读权限无法创建版本快照');
    }

    const nextVersionNum = doc.currentVersion + 1;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true },
    });

    const [snapshot] = await this.prisma.$transaction([
      this.prisma.documentVersion.create({
        data: {
          docId,
          versionNum: nextVersionNum,
          title: doc.title,
          contentAst: (doc.contentAst as any) || { type: 'doc', content: [] },
          contentMd: doc.contentMd || '',
          changeNote: dto.changeNote || null,
          authorId: userId,
        },
      }),
      this.prisma.document.update({
        where: { id: docId },
        data: {
          currentVersion: nextVersionNum,
        },
      }),
    ]);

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

  /**
   * 获取版本历史列表 (API-40)
   */
  async getVersions(docId: string, userId?: string): Promise<DocumentVersionSummary[]> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    if (userId) {
      const perm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
      if (perm === DocPermission.NONE) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }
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

  /**
   * 获取特定历史版本详情 (API-41)
   */
  async getVersionDetail(
    docId: string,
    vId: string,
    userId?: string,
  ): Promise<DocumentVersionDetail> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    if (userId) {
      const perm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
      if (perm === DocPermission.NONE) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }
    }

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
      contentAst: version.contentAst as Record<string, any>,
      contentMd: version.contentMd,
      createdAt: version.createdAt.toISOString(),
    };
  }

  /**
   * 双版本 Myers Diff 差异计算 (API-42)
   */
  async diffVersions(
    docId: string,
    baseVersionNum: number,
    targetVersionNum: number,
    userId?: string,
  ): Promise<VersionDiffResult> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    if (userId) {
      const perm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
      if (perm === DocPermission.NONE) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }
    }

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

  /**
   * 历史版本前向追加恢复 (API-43, COMP-03)
   * 恢复历史版本时单调递增生成 V_{n+1}，覆写最新正文，严禁物理删除中间快照
   */
  async restoreVersion(
    docId: string,
    vId: string,
    userId: string,
  ): Promise<{ newVersion: number }> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const perm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (perm === DocPermission.READ) {
      throw new ForbiddenException('只读权限无法执行版本恢复');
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

    // 1. 前向单调递增生成新版本号 V_{n+1}
    const nextVersionNum = doc.currentVersion + 1;

    // 2. 事务：覆写主表最新正文 + 插入全新快照 (保持历史完整单调)
    await this.prisma.$transaction([
      this.prisma.document.update({
        where: { id: docId },
        data: {
          contentAst: snapshot.contentAst as any,
          contentMd: snapshot.contentMd,
          currentVersion: nextVersionNum,
        },
      }),
      this.prisma.documentVersion.create({
        data: {
          docId,
          versionNum: nextVersionNum,
          title: doc.title,
          contentAst: snapshot.contentAst as any,
          contentMd: snapshot.contentMd,
          changeNote: `回滚自历史版本 V${snapshot.versionNum}`,
          authorId: userId,
        },
      }),
    ]);

    // 3. 广播 VERSION_RESTORED_RESET 信令通知网关与客户端重建 Y.Doc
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
