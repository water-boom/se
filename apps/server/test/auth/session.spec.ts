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
});
