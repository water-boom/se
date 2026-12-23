import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from '../../src/modules/auth/auth.service';
import { JwtStrategy, JwtPayload } from '../../src/modules/auth/jwt.strategy';

describe('Session revocation', () => {
  it('revokes the access and refresh tokens for the logged-out session', async () => {
    const jwt = new JwtService();
    const values = new Map<string, string>();
    const redis = {
      get: jest.fn(async (key: string) => values.get(key) || null),
      set: jest.fn(async (key: string, value: string) => { values.set(key, value); return 'OK'; }),
    };
    const user = { id: 'user-1', email: 'user@example.com', username: 'User', avatarUrl: null, createdAt: new Date() };
    const prisma = { user: { findUnique: jest.fn(async () => user) } };
    const config = { get: (key: string) => key === 'JWT_ACCESS_SECRET' ? 'access-secret' :
      key === 'JWT_REFRESH_SECRET' ? 'refresh-secret' : null };
    const service = new AuthService(prisma as any, jwt, config as any, redis as any);
    const strategy = new JwtStrategy(config as any, prisma as any, redis as any);
    const tokens = await service.generateTokens(user);
    const access = await jwt.verifyAsync<JwtPayload>(tokens.accessToken, { secret: 'access-secret' });
    const identity = await strategy.validate(access);
    await service.logout(identity as any);
    await expect(strategy.validate(access)).rejects.toThrow(UnauthorizedException);
    await expect(service.refresh({ refreshToken: tokens.refreshToken })).rejects.toThrow(UnauthorizedException);
  });

  it('rejects concurrent refresh token replay via atomic NX revocation', async () => {
    const jwt = new JwtService();
    const values = new Map<string, string>();
    const redis = {
      get: jest.fn(async (key: string) => values.get(key) || null),
      set: jest.fn(async (key: string, value: string, ...args: any[]) => {
        if (args.includes('NX') && values.has(key)) return null;
        values.set(key, value);
        return 'OK';
      }),
    };
    const user = { id: 'user-1', email: 'user@example.com', username: 'User', avatarUrl: null, createdAt: new Date() };
    const prisma = { user: { findUnique: jest.fn(async () => user) } };
    const config = {
      get: (key: string) =>
        key === 'JWT_ACCESS_SECRET'
          ? 'access-secret'
          : key === 'JWT_REFRESH_SECRET'
            ? 'refresh-secret'
            : null,
    };
    const service = new AuthService(prisma as any, jwt, config as any, redis as any);
    const tokens = await service.generateTokens(user);

    const results = await Promise.allSettled([
      service.refresh({ refreshToken: tokens.refreshToken }),
      service.refresh({ refreshToken: tokens.refreshToken }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(UnauthorizedException);
  });

  it('rejects unsafe avatarUrl schemes while allowing http, https, and single-slash relative paths', async () => {
    const { BadRequestException } = await import('@nestjs/common');
    const jwt = new JwtService();
    const user = { id: 'user-1', email: 'user@example.com', username: 'User', avatarUrl: null, createdAt: new Date() };
    const prisma = {
      user: {
        findUnique: jest.fn(async () => user),
        update: jest.fn(async ({ data }: any) => ({ ...user, ...data })),
      },
    };
    const config = {
      get: (key: string) =>
        key === 'JWT_ACCESS_SECRET'
          ? 'access-secret'
          : key === 'JWT_REFRESH_SECRET'
            ? 'refresh-secret'
            : null,
    };
    const service = new AuthService(prisma as any, jwt, config as any, {} as any);

    await expect(service.updateProfile('user-1', { avatarUrl: 'javascript:alert(1)' })).rejects.toThrow(BadRequestException);
    await expect(service.updateProfile('user-1', { avatarUrl: 'data:text/html,<script>' })).rejects.toThrow(BadRequestException);
    await expect(service.updateProfile('user-1', { avatarUrl: '//evil.example/a.png' })).rejects.toThrow(BadRequestException);
    await expect(service.updateProfile('user-1', { avatarUrl: 'not-a-url' })).rejects.toThrow(BadRequestException);

    await expect(service.updateProfile('user-1', { avatarUrl: '/avatars/slate.svg' })).resolves.toMatchObject({ avatarUrl: '/avatars/slate.svg' });
    await expect(service.updateProfile('user-1', { avatarUrl: 'https://example.com/a.png' })).resolves.toMatchObject({ avatarUrl: 'https://example.com/a.png' });
  });
});

