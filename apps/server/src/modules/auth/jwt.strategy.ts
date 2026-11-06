import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';

export interface JwtPayload {
  sub?: string;
  email?: string;
  username?: string;
  tokenType: 'access' | 'refresh' | 'share';
  docId?: string;
  shareToken?: string;
  permission?: string;
  allowExport?: boolean;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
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
      if (payload.shareToken) {
        const share = await this.prisma.documentShare.findUnique({
          where: { shareToken: payload.shareToken },
        });
        if (!share || (share.expiresAt && share.expiresAt.getTime() < Date.now())) {
          throw new UnauthorizedException('外链分享不存在、已过期或已被吊销');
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
    return user;
  }
}
