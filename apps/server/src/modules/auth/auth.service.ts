import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { User } from '@prisma/client';
import {
  AuthResponseData,
  AuthTokens,
  UserProfile,
} from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RegisterRequestDto } from './dto/register.dto';
import { LoginRequestDto } from './dto/login.dto';
import { RefreshTokenRequestDto } from './dto/refresh-token.dto';
import { JwtPayload } from './jwt.strategy';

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
  ) {
    this.accessSecret =
      this.configService.get<string>('JWT_ACCESS_SECRET') ||
      'syncnote_access_super_secret_key_2026_at_least_32_bytes';
    this.refreshSecret =
      this.configService.get<string>('JWT_REFRESH_SECRET') ||
      'syncnote_refresh_super_secret_key_2026_at_least_32_bytes';
    this.accessExpiresIn =
      this.configService.get<string>('JWT_ACCESS_EXPIRES_IN') || '2h';
    this.refreshExpiresIn =
      this.configService.get<string>('JWT_REFRESH_EXPIRES_IN') || '7d';
  }

  async register(dto: RegisterRequestDto): Promise<AuthResponseData> {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase().trim() },
    });
    if (existing) {
      throw new ConflictException('该邮箱已被注册');
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(dto.password, salt);

    const user = await this.prisma.user.create({
      data: {
        email: dto.email.toLowerCase().trim(),
        username: dto.username.trim(),
        passwordHash,
      },
    });

    const tokens = await this.generateTokens(user);

    return {
      user: this.formatUserProfile(user),
      tokens,
    };
  }

  async login(dto: LoginRequestDto): Promise<AuthResponseData> {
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

    if (payload.tokenType !== 'refresh') {
      throw new UnauthorizedException('凭据类型错误');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user) {
      throw new UnauthorizedException('用户不存在或已失效');
    }

    return this.generateTokens(user);
  }

  logout(): { success: boolean } {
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

  async generateTokens(user: Pick<User, 'id' | 'email' | 'username'>): Promise<AuthTokens> {
    const basePayload = {
      sub: user.id,
      email: user.email,
      username: user.username,
    };

    const accessToken = await this.jwtService.signAsync(
      { ...basePayload, tokenType: 'access' },
      {
        secret: this.accessSecret,
        expiresIn: this.accessExpiresIn,
      },
    );

    const refreshToken = await this.jwtService.signAsync(
      { ...basePayload, tokenType: 'refresh' },
      {
        secret: this.refreshSecret,
        expiresIn: this.refreshExpiresIn,
      },
    );

    const decoded: any = this.jwtService.decode(accessToken);
    const expiresIn =
      decoded && typeof decoded === 'object' && decoded.exp && decoded.iat
        ? decoded.exp - decoded.iat
        : 7200;

    return {
      accessToken,
      refreshToken,
      expiresIn,
    };
  }

  formatUserProfile(user: User): UserProfile {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      avatarUrl: user.avatarUrl,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
