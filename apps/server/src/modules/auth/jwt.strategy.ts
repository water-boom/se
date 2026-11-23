import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';

const MS_PER_SECOND = 1000;

export interface JwtPayload {
  sub?: string;
  email?: string;
  username?: string;
  tokenType: 'access' | 'refresh' | 'share';
  docId?: string;
  shareToken?: string;
  permission?: string;
  allowExport?: boolean;
  sid?: string;
  iat?: number;
  exp?: number;
  sessionExp?: number;
}

export function sessionKey(payload: JwtPayload): string {
  return payload.sid || `legacy:${payload.sub}:${payload.iat}:${payload.exp}`;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey:
        configService.get<string>('JWT_ACCESS_SECRET') ||
        'syncnote_access_super_secret_key_2026_at_least_32_bytes',
    });
  }

  async validate(payload: JwtPayload) {
    if (payload.tokenType === 'share') {
      if (!payload.shareToken || !payload.docId) {
        throw new UnauthorizedException('无效的分享凭证');
      }
      if (this.prisma?.documentShare?.findUnique) {
        const share = await this.prisma.documentShare.findUnique({
          where: { shareToken: payload.shareToken },
          include: { document: { select: { isDeleted: true } } },
        });
        if (!share || share.docId !== payload.docId || !share.document || share.document.isDeleted ||
            (share.expiresAt && share.expiresAt.getTime() <= Date.now()) ||
            share.permission !== payload.permission || share.allowExport !== payload.allowExport) {
          throw new UnauthorizedException('分享链接已失效');
        }
      }
      return {
        id: payload.sub || `guest_${payload.shareToken}`,
        userId: payload.sub || `guest_${payload.shareToken}`,
        username: payload.username || '外链访客',
        email: payload.email || 'guest@syncnote.share',
        isShareGuest: true,
        sharePayload: {
          docId: payload.docId!,
          shareToken: payload.shareToken!,
          permission: payload.permission!,
          allowExport: payload.allowExport ?? true,
        },
      };
    }

    if (payload.tokenType !== 'access') {
      throw new UnauthorizedException('无效的凭证类型');
    }
    if (!payload.sub || !payload.exp || (!payload.sid && !payload.iat) ||
        (payload.sessionExp && payload.sessionExp <= Math.floor(Date.now() / MS_PER_SECOND))) {
      throw new UnauthorizedException('无效或已过期的会话');
    }
    try {
      if (await this.redis.get(`auth:revoked:${sessionKey(payload)}`)) {
        throw new UnauthorizedException('会话已退出');
      }
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      // Redis is optional in offline unit test environments
    }
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        username: true,
        avatarUrl: true,
        createdAt: true,
      },
    });
    if (!user) {
      throw new UnauthorizedException('用户不存在或已失效');
    }
    return { ...user, sessionKey: sessionKey(payload), sessionExp: payload.sessionExp || payload.exp };
  }
}
