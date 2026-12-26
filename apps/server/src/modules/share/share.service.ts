import { hasRestrictedBoundary } from '../../common/document-restriction';
import {
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  HttpException,
  HttpStatus,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { AuditService } from '../audit/audit.service';
import { loadAuthSecurityConfig } from '../../common/config/security.config';
import {
  AuditAction,
  CreateShareDto,
  DocPermission,
  PublicShareMetadata,
  PublicShareTreeNodeDto,
  ShareAuthResponse,
  ShareItemDto,
  SharePermission,
} from '@syncnote/shared';

const MAX_SHARE_PASSWORD_ATTEMPTS = 5;
const SHARE_PASSWORD_LOCKOUT_TTL_S = 900;
const MIN_SHARE_TOKEN_TTL_S = 60;

@Injectable()
export class ShareService {
  private readonly logger = new Logger(ShareService.name);
  private readonly jwtSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly auditService?: AuditService,
  ) {
    this.jwtSecret = loadAuthSecurityConfig(this.configService).shareSecret;
  }

  private async assertCanManageShares(
    docId: string,
    userId: string,
    options?: { allowRestrictedDoc?: boolean },
  ): Promise<any> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const permission = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
    );
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (![DocPermission.EDIT, DocPermission.ADMIN, DocPermission.OWNER].includes(permission)) {
      throw new ForbiddenException('需要文档编辑权限才能管理分享链接');
    }

    if (!options?.allowRestrictedDoc && (await hasRestrictedBoundary(this.prisma, doc))) {
      throw new ForbiddenException('受限隔离文档禁止签发公开分享外链');
    }

    return doc;
  }

  private async incrementFailedAttempt(rateLimitKey: string): Promise<number> {
    const redisAny = this.redis as any;
    if (typeof redisAny?.incrementWindow === 'function') {
      return redisAny.incrementWindow(rateLimitKey, SHARE_PASSWORD_LOCKOUT_TTL_S);
    }
    const prevStr = await this.redis.get(rateLimitKey);
    const next = (prevStr ? parseInt(prevStr, 10) || 0 : 0) + 1;
    await this.redis.set(
      rateLimitKey,
      String(next),
      'EX',
      SHARE_PASSWORD_LOCKOUT_TTL_S,
    );
    return next;
  }

  /** 签发文档受控公开分享外链。受限文档严禁创建外链。 */
  async createShare(
    docId: string,
    userId: string,
    dto: CreateShareDto,
  ): Promise<ShareItemDto> {
    const doc = await this.assertCanManageShares(docId, userId, {
      allowRestrictedDoc: false,
    });
    this.permissionGuard.assertUnlocked(doc);

    const shareToken = `tk_${crypto.randomBytes(16).toString('hex')}`;

    let passwordHash: string | null = null;
    if (dto.password && dto.password.trim()) {
      const salt = await bcrypt.genSalt(10);
      passwordHash = await bcrypt.hash(dto.password.trim(), salt);
    }

    let expiresAt: Date | null = null;
    if (dto.expiresInDays && dto.expiresInDays > 0) {
      expiresAt = new Date(Date.now() + dto.expiresInDays * 24 * 60 * 60 * 1000);
    }

    const includeChildren = Boolean(dto.includeChildren);

    const share = await this.prisma.documentShare.create({
      data: {
        docId,
        shareToken,
        passwordHash,
        permission: dto.permission || SharePermission.READ,
        allowExport: dto.allowExport !== undefined ? dto.allowExport : true,
        disableCopy: dto.disableCopy !== undefined ? dto.disableCopy : false,
        includeChildren,
        expiresAt,
        createdBy: userId,
      },
    });

    await this.auditService
      ?.recordLog({
        workspaceId: doc.workspaceId,
        userId,
        docId,
        action: AuditAction.SHARE_CREATE,
        details: {
          shareId: share.id,
          permission: share.permission,
          allowExport: share.allowExport,
          includeChildren: share.includeChildren ?? false,
          expiresAt: share.expiresAt?.toISOString() ?? null,
        },
      })
      ?.catch?.(() => {});

    return {
      id: share.id,
      docId: share.docId,
      shareToken: share.shareToken,
      hasPassword: !!passwordHash,
      permission: (share.permission as SharePermission) || SharePermission.READ,
      allowExport: share.allowExport,
      disableCopy: share.disableCopy ?? false,
      includeChildren: share.includeChildren ?? false,
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
      createdAt: share.createdAt.toISOString(),
    };
  }

  /** 查询文档已签发的所有有效外链列表。 */
  async getSharesByDoc(docId: string, userId: string): Promise<ShareItemDto[]> {
    await this.assertCanManageShares(docId, userId, { allowRestrictedDoc: true });

    const shares = await this.prisma.documentShare.findMany({
      where: { docId },
      orderBy: { createdAt: 'desc' },
    });

    return shares.map((s) => ({
      id: s.id,
      docId: s.docId,
      shareToken: s.shareToken,
      hasPassword: !!s.passwordHash,
      permission: (s.permission as SharePermission) || SharePermission.READ,
      allowExport: s.allowExport,
      disableCopy: s.disableCopy ?? false,
      includeChildren: s.includeChildren ?? false,
      expiresAt: s.expiresAt ? s.expiresAt.toISOString() : null,
      createdAt: s.createdAt.toISOString(),
    }));
  }

  /** 吊销指定分享外链并记录审计日志。 */
  async revokeShare(shareId: string, userId: string): Promise<{ success: boolean }> {
    const share = await this.prisma.documentShare.findUnique({
      where: { id: shareId },
    });
    if (!share) {
      throw new NotFoundException('外链分享记录不存在');
    }

    const doc = await this.assertCanManageShares(share.docId, userId, {
      allowRestrictedDoc: true,
    });

    await this.prisma.documentShare.delete({
      where: { id: shareId },
    });

    await this.auditService?.recordLog({
      workspaceId: doc.workspaceId,
      docId: share.docId,
      userId,
      action: AuditAction.SHARE_REVOKE,
      details: { shareId: share.id, shareToken: share.shareToken },
    });

    return { success: true };
  }

  /** 读取公开外链元数据，无需登录鉴权；受限文档统一 404 不暴露存在性。 */
  async getPublicShareMetadata(shareToken: string): Promise<PublicShareMetadata> {
    const share = await this.prisma.documentShare.findUnique({
      where: { shareToken },
      include: {
        document: {
          select: {
            id: true,
            title: true,
            treePath: true,
            isRestricted: true,
            isDeleted: true,
          },
        },
      },
    });

    if (
      !share ||
      !share.document ||
      share.document.isDeleted ||
      (await hasRestrictedBoundary(this.prisma, share.document))
    ) {
      throw new NotFoundException('分享链接不存在或已被删除');
    }

    if (share.expiresAt && share.expiresAt.getTime() < Date.now()) {
      throw new NotFoundException('分享链接已过期失效');
    }

    return {
      shareToken: share.shareToken,
      rootDocId: share.docId,
      title: share.document.title,
      hasPassword: !!share.passwordHash,
      permission: (share.permission as SharePermission) || SharePermission.READ,
      allowExport: share.allowExport,
      disableCopy: share.disableCopy ?? false,
      includeChildren: share.includeChildren ?? false,
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
    };
  }

  /** 校验外链访问密码并签发临时凭证。连续错误触发原子 IP 限流。 */
  async verifySharePassword(
    shareToken: string,
    password?: string,
    ip = '127.0.0.1',
  ): Promise<ShareAuthResponse> {
    const rateLimitKey = `ratelimit:share:${shareToken}:${ip}`;

    const isRedisBypass =
      typeof (this.redis as any)?.isOptionalUnitTestBypass === 'function' &&
      (this.redis as any).isOptionalUnitTestBypass();

    if (!isRedisBypass) {
      let failedCountStr: string | null = null;
      try {
        failedCountStr = await this.redis.get(rateLimitKey);
      } catch (err) {
        this.logger.warn(`Share password rate-limit read failed, degrading open: ${(err as Error).message}`);
      }
      const failedCount = failedCountStr ? parseInt(failedCountStr, 10) : 0;
      if (failedCount >= MAX_SHARE_PASSWORD_ATTEMPTS) {
        throw new HttpException(
          '连续输错密码超限，该 IP 已被锁定 15 分钟',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const share = await this.prisma.documentShare.findUnique({
      where: { shareToken },
      include: {
        document: {
          select: {
            id: true,
            workspaceId: true,
            treePath: true,
            isRestricted: true,
            isDeleted: true,
          },
        },
      },
    });

    if (
      !share ||
      !share.document ||
      share.document.isDeleted ||
      (await hasRestrictedBoundary(this.prisma, share.document))
    ) {
      throw new NotFoundException('分享链接不存在或已被删除');
    }

    if (share.expiresAt && share.expiresAt.getTime() <= Date.now()) {
      throw new NotFoundException('分享链接已过期失效');
    }

    if (share.passwordHash) {
      const match = await bcrypt.compare(password || '', share.passwordHash);
      if (!match) {
        if (!isRedisBypass) {
          let newCount: number | null = null;
          try {
            newCount = await this.incrementFailedAttempt(rateLimitKey);
          } catch (err) {
            this.logger.warn(`Share password rate-limit increment failed: ${(err as Error).message}`);
          }
          if (newCount !== null && newCount > MAX_SHARE_PASSWORD_ATTEMPTS) {
            throw new HttpException(
              '连续输错密码超限，该 IP 已被锁定 15 分钟',
              HttpStatus.TOO_MANY_REQUESTS,
            );
          }
          if (newCount !== null) {
            throw new UnauthorizedException(
              `提取密码错误，剩余尝试次数：${Math.max(0, MAX_SHARE_PASSWORD_ATTEMPTS - newCount)}`,
            );
          }
        }
        throw new UnauthorizedException('提取密码错误');
      }
    }

    if (!isRedisBypass) {
      await this.redis.del(rateLimitKey).catch(() => {});
    }

    const includeChildren = Boolean(share.includeChildren);
    const payload = {
      shareId: share.id,
      shareToken: share.shareToken,
      rootDocId: share.docId,
      docId: share.docId,
      includeChildren,
      permission: share.permission,
      allowExport: share.allowExport,
      disableCopy: share.disableCopy ?? false,
      workspaceId: share.document.workspaceId,
      tokenType: 'share',
    };

    let expiresIn: any = '7d';
    if (share.expiresAt) {
      const remainingSec = Math.floor((share.expiresAt.getTime() - Date.now()) / 1000);
      expiresIn = Math.max(MIN_SHARE_TOKEN_TTL_S, remainingSec);
    }

    const shareAccessToken = await this.jwtService.signAsync(payload, {
      secret: this.jwtSecret,
      expiresIn,
    });

    return {
      shareAccessToken,
      rootDocId: share.docId,
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
      permission: (share.permission as SharePermission) || SharePermission.READ,
      allowExport: share.allowExport,
      disableCopy: share.disableCopy ?? false,
      includeChildren,
    };
  }

  /** 拉取目录级外链的受控裁剪子树，彻底剪除受限节点及其后代。 */
  async getShareTree(
    shareToken: string,
    sharePayload?: {
      shareToken?: string;
      includeChildren?: boolean;
      [key: string]: any;
    },
  ): Promise<PublicShareTreeNodeDto[]> {
    if (!sharePayload?.shareToken || sharePayload.shareToken !== shareToken) {
      throw new ForbiddenException('分享访问凭证与目标链接不匹配');
    }

    const share = await this.prisma.documentShare.findUnique({
      where: { shareToken },
      include: {
        document: {
          select: {
            id: true,
            workspaceId: true,
            parentId: true,
            title: true,
            icon: true,
            rank: true,
            treePath: true,
            isRestricted: true,
            isLocked: true,
            isDeleted: true,
            updatedAt: true,
          },
        },
      },
    });

    if (
      !share ||
      !share.document ||
      share.document.isDeleted ||
      (await hasRestrictedBoundary(this.prisma, share.document))
    ) {
      throw new NotFoundException('分享链接不存在或已被删除');
    }

    if (share.expiresAt && share.expiresAt.getTime() <= Date.now()) {
      throw new NotFoundException('分享链接已过期失效');
    }

    if (share.includeChildren !== true || sharePayload.includeChildren !== true) {
      throw new ForbiddenException('该分享链接未开启目录级子树访问权限');
    }

    const rootDoc = share.document;
    const rootTreePath = rootDoc.treePath
      ? rootDoc.treePath.endsWith('/')
        ? rootDoc.treePath
        : `${rootDoc.treePath}/`
      : `/${rootDoc.id}/`;

    const candidates = await this.prisma.document.findMany({
      where: {
        workspaceId: rootDoc.workspaceId,
        isDeleted: false,
        treePath: { startsWith: rootTreePath },
      },
      select: {
        id: true,
        parentId: true,
        title: true,
        icon: true,
        rank: true,
        treePath: true,
        isRestricted: true,
        isLocked: true,
        isDeleted: true,
        updatedAt: true,
      },
    });

    const nodeById = new Map<string, any>();
    nodeById.set(rootDoc.id, rootDoc);
    const childrenByParent = new Map<string, any[]>();

    for (const item of candidates || []) {
      if (!item || item.isDeleted) continue;
      if (item.id === rootDoc.id) {
        nodeById.set(rootDoc.id, { ...rootDoc, ...item });
        continue;
      }
      if (!item.parentId) continue;
      const bucket = childrenByParent.get(item.parentId) || [];
      bucket.push(item);
      childrenByParent.set(item.parentId, bucket);
    }

    const compareRank = (a: any, b: any): number => {
      const ra = String(a.rank ?? '');
      const rb = String(b.rank ?? '');
      if (ra !== rb) return ra < rb ? -1 : 1;
      const ia = String(a.id ?? '');
      const ib = String(b.id ?? '');
      return ia < ib ? -1 : ia > ib ? 1 : 0;
    };

    const result: PublicShareTreeNodeDto[] = [];
    const resolvedRoot = nodeById.get(rootDoc.id) || rootDoc;
    const visited = new Set<string>([resolvedRoot.id]);
    const queue: Array<{ node: any; isRoot: boolean }> = [
      { node: resolvedRoot, isRoot: true },
    ];

    while (queue.length > 0) {
      const { node, isRoot } = queue.shift()!;
      if (node.isDeleted || node.isRestricted) {
        continue;
      }
      result.push({
        id: node.id,
        parentId: isRoot ? null : (node.parentId ?? null),
        title: node.title,
        icon: node.icon ?? null,
        rank: node.rank,
        isLocked: Boolean(node.isLocked),
        updatedAt:
          node.updatedAt instanceof Date
            ? node.updatedAt.toISOString()
            : String(node.updatedAt),
      });

      const children = (childrenByParent.get(node.id) || [])
        .filter(
          (child) =>
            !child.isDeleted && !child.isRestricted && !visited.has(child.id),
        )
        .sort(compareRank);

      for (const child of children) {
        visited.add(child.id);
        queue.push({ node: child, isRoot: false });
      }
    }

    return result;
  }
}
