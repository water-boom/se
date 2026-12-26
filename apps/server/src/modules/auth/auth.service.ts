import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { User } from '@prisma/client';
import {
  AuditAction,
  AuthResponseData,
  AuthTokens,
  UserProfile,
  UpdateProfileDto,
  UpdatePasswordDto,
} from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { randomUUID } from 'crypto';
import { loadAuthSecurityConfig } from '../../common/config/security.config';
import { AuditService } from '../audit/audit.service';
import { RegisterRequestDto } from './dto/register.dto';
import { LoginRequestDto } from './dto/login.dto';
import { RefreshTokenRequestDto } from './dto/refresh-token.dto';
import { StarterService } from '../starter/starter.service';
import { JwtPayload } from './jwt.strategy';

const BCRYPT_SALT_ROUNDS = 10;
const MIN_PASSWORD_LENGTH = 8;
const JWT_ACCESS_EXPIRES_IN_S = 7200;
const USER_MIN_IAT_TTL_S = 7 * 24 * 60 * 60;
const MS_PER_SECOND = 1000;

@Injectable()
export class AuthService {
  private readonly accessSecret: string;
  private readonly refreshSecret: string;
  private readonly accessExpiresIn: string;
  private readonly refreshExpiresIn: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redis: RedisService,
    @Optional() private readonly auditService?: AuditService,
    @Optional() private readonly starter?: StarterService,
  ) {
    const security = loadAuthSecurityConfig(this.configService);
    this.accessSecret = security.accessSecret;
    this.refreshSecret = security.refreshSecret;
    this.accessExpiresIn = security.accessExpiresIn;
    this.refreshExpiresIn = security.refreshExpiresIn;
  }

  private isRedisOptionalInTest(): boolean {
    return (
      typeof (this.redis as any)?.isOptionalUnitTestBypass === 'function' &&
      (this.redis as any).isOptionalUnitTestBypass()
    );
  }

  async register(dto: RegisterRequestDto, ipAddress?: string): Promise<AuthResponseData> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) {
      throw new ConflictException('该邮箱已被注册');
    }

    const salt = await bcrypt.genSalt(BCRYPT_SALT_ROUNDS);
    const passwordHash = await bcrypt.hash(dto.password, salt);

    const user = await this.prisma.user.create({
      data: {
        email: normalizedEmail,
        username: dto.username.trim(),
        passwordHash,
      },
    });

    await this.starter?.onRegistration(user.id);
    const tokens = await this.generateTokens(user);
    await this.auditService?.recordLog({
      workspaceId: null,
      userId: user.id,
      action: AuditAction.USER_REGISTER,
      ipAddress: ipAddress ?? null,
      details: { email: user.email },
    });

    return {
      user: this.formatUserProfile(user),
      tokens,
    };
  }

  async login(dto: LoginRequestDto, ipAddress?: string): Promise<AuthResponseData> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase().trim() },
    });
    if (!user) {
      throw new UnauthorizedException('邮箱或密码错误');
    }

    const isMatch = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException('邮箱或密码错误');
    }

    const tokens = await this.generateTokens(user);
    await this.auditService?.recordLog({
      workspaceId: null,
      userId: user.id,
      action: AuditAction.USER_LOGIN,
      ipAddress: ipAddress ?? null,
      details: { email: user.email },
    });

    return {
      user: this.formatUserProfile(user),
      tokens,
    };
  }

  async refresh(dto: RefreshTokenRequestDto): Promise<AuthTokens> {
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(
        dto.refreshToken,
        {
          secret: this.refreshSecret,
        },
      );
    } catch {
      throw new UnauthorizedException('无效或已过期的刷新令牌');
    }

    if (payload.tokenType !== 'refresh' || !payload.sid || !payload.exp || !payload.sub) {
      throw new UnauthorizedException('凭据类型错误');
    }

    const testBypass = this.isRedisOptionalInTest();
    if (!testBypass) {
      try {
        if (await this.redis.get(`auth:revoked:${payload.sid}`)) {
          throw new UnauthorizedException('会话已退出');
        }
        const minIatStr = await this.redis.get(`auth:user_min_iat:${payload.sub}`);
        if (minIatStr && payload.iat !== undefined) {
          const minIat = parseInt(minIatStr, 10);
          if (!Number.isNaN(minIat) && payload.iat < minIat) {
            throw new UnauthorizedException('安全凭证已更新，请重新登录');
          }
        }
      } catch (err) {
        if (err instanceof UnauthorizedException) throw err;
        throw new UnauthorizedException('会话校验服务不可用');
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user) {
      throw new UnauthorizedException('用户不存在或已失效');
    }

    // Rotate session ID on refresh and atomically revoke the consumed refresh session key.
    if (!testBypass) {
      const ttl = Math.max(1, payload.exp - Math.floor(Date.now() / MS_PER_SECOND));
      try {
        const claimed = await this.redis.set(
          `auth:revoked:${payload.sid}`,
          '1',
          'EX',
          ttl,
          'NX',
        );
        if (claimed === null) {
          throw new UnauthorizedException('会话已退出');
        }
      } catch (err) {
        if (err instanceof UnauthorizedException) throw err;
        throw new UnauthorizedException('会话刷新失败，请重新登录');
      }
    }

    return this.generateTokens(user, randomUUID(), payload.exp);
  }

  async logout(session: { sessionKey?: string; sessionExp?: number }): Promise<{ success: boolean }> {
    if (!session.sessionKey || !session.sessionExp) {
      throw new UnauthorizedException('无效的会话');
    }
    const ttl = Math.max(1, session.sessionExp - Math.floor(Date.now() / MS_PER_SECOND));
    if (!this.isRedisOptionalInTest()) {
      await this.redis.set(`auth:revoked:${session.sessionKey}`, '1', 'EX', ttl);
    }
    return { success: true };
  }

  async getMe(userId: string): Promise<UserProfile> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new NotFoundException('用户不存在');
    }
    return this.formatUserProfile(user);
  }

  private assertSafeAvatarUrl(avatarUrl: string): void {
    // Allow single-slash relative paths (reject protocol-relative //host) or http/https URLs.
    if (avatarUrl.startsWith('/')) {
      if (avatarUrl.startsWith('//')) {
        throw new BadRequestException('头像地址不支持协议相对路径');
      }
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(avatarUrl);
    } catch {
      throw new BadRequestException('头像地址格式不正确');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new BadRequestException('头像地址仅支持 http、https 或站内相对路径');
    }
  }

  async updateProfile(userId: string, dto: UpdateProfileDto): Promise<UserProfile> {
    if (userId.startsWith('guest_')) {
      throw new ForbiddenException('外链访客无法修改个人资料');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new NotFoundException('用户不存在');
    }

    const data: { username?: string; avatarUrl?: string | null } = {};
    if (dto.username !== undefined) {
      const trimmed = dto.username.trim();
      if (!trimmed) {
        throw new BadRequestException('用户名不能为空');
      }
      data.username = trimmed;
    }
    if (dto.avatarUrl !== undefined) {
      const trimmedAvatar = dto.avatarUrl ? dto.avatarUrl.trim() : null;
      if (trimmedAvatar) {
        this.assertSafeAvatarUrl(trimmedAvatar);
      }
      data.avatarUrl = trimmedAvatar || null;
    }

    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data,
    });

    return this.formatUserProfile(updatedUser);
  }

  async updatePassword(
    userId: string,
    dto: UpdatePasswordDto,
    session?: { sessionKey?: string; sessionExp?: number },
  ): Promise<{ success: boolean; message: string }> {
    if (userId.startsWith('guest_')) {
      throw new ForbiddenException('外链访客无法修改安全凭证');
    }

    if (!dto.oldPassword) {
      throw new BadRequestException('旧密码不能为空');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new NotFoundException('用户不存在');
    }

    const isOldMatch = await bcrypt.compare(dto.oldPassword, user.passwordHash);
    if (!isOldMatch) {
      throw new BadRequestException('旧密码不正确');
    }

    if (!dto.newPassword || dto.newPassword.length < MIN_PASSWORD_LENGTH) {
      throw new BadRequestException(`新密码长度不能少于 ${MIN_PASSWORD_LENGTH} 位`);
    }

    if (dto.newPassword === dto.oldPassword) {
      throw new BadRequestException('新密码不能与旧密码相同');
    }

    const isSameAsOld = await bcrypt.compare(dto.newPassword, user.passwordHash);
    if (isSameAsOld) {
      throw new BadRequestException('新密码不能与旧密码相同');
    }

    const salt = await bcrypt.genSalt(BCRYPT_SALT_ROUNDS);
    const passwordHash = await bcrypt.hash(dto.newPassword, salt);

    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });

    // Invalidate all previously issued sessions for this user.
    if (!this.isRedisOptionalInTest()) {
      const minIat = Math.floor(Date.now() / MS_PER_SECOND) + 1;
      await this.redis.set(
        `auth:user_min_iat:${userId}`,
        String(minIat),
        'EX',
        USER_MIN_IAT_TTL_S,
      ).catch(() => {});
      if (session?.sessionKey && session?.sessionExp) {
        const ttl = Math.max(1, session.sessionExp - Math.floor(Date.now() / MS_PER_SECOND));
        await this.redis.set(`auth:revoked:${session.sessionKey}`, '1', 'EX', ttl).catch(() => {});
      }
    }

    return { success: true, message: '密码修改成功' };
  }

  async generateTokens(
    user: Pick<User, 'id' | 'email' | 'username'>,
    sessionId: string = randomUUID(),
    sessionExp?: number,
  ): Promise<AuthTokens> {
    const basePayload = {
      sub: user.id,
      email: user.email,
      username: user.username,
    };

    const refreshToken = await this.jwtService.signAsync(
      { ...basePayload, tokenType: 'refresh', sid: sessionId },
      {
        secret: this.refreshSecret,
        expiresIn: sessionExp
          ? Math.max(1, sessionExp - Math.floor(Date.now() / MS_PER_SECOND))
          : this.refreshExpiresIn,
      },
    );
    const decoded = this.jwtService.decode(refreshToken) as { exp?: number } | null;
    if (!decoded?.exp) throw new Error('刷新令牌缺少过期时间');
    const accessToken = await this.jwtService.signAsync(
      { ...basePayload, tokenType: 'access', sid: sessionId, sessionExp: decoded.exp },
      {
        secret: this.accessSecret,
        expiresIn: this.accessExpiresIn,
      },
    );

    return {
      accessToken,
      refreshToken,
      expiresIn: this.parseExpiresInSeconds(this.accessExpiresIn),
    };
  }

  private parseExpiresInSeconds(value: string): number {
    const trimmed = String(value || '').trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : JWT_ACCESS_EXPIRES_IN_S;
    }
    const match = /^(\d+)\s*([smhd])$/i.exec(trimmed);
    if (!match) return JWT_ACCESS_EXPIRES_IN_S;
    const amount = Number(match[1]);
    const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
    const unit = multipliers[match[2].toLowerCase()];
    const total = amount * unit;
    return Number.isSafeInteger(total) && total > 0 ? total : JWT_ACCESS_EXPIRES_IN_S;
  }

  private formatUserProfile(user: User): UserProfile {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      avatarUrl: user.avatarUrl,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
