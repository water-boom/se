import { ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RateLimitGuard, RateLimitOptions } from '../../src/common/guards/rate-limit.guard';

describe('RateLimitGuard actor identity', () => {
  const options: RateLimitOptions = {
    keyPrefix: 'unit',
    limit: 1,
    windowSeconds: 60,
  };

  function buildContext(user?: { id: string }, ip = '203.0.113.10'): ExecutionContext {
    return {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ ip, user }),
        getResponse: () => ({}),
        getNext: () => ({}),
      }),
    } as unknown as ExecutionContext;
  }

  it('uses the authenticated userId instead of the shared proxy IP', async () => {
    const reflector = { getAllAndOverride: () => options } as unknown as Reflector;
    const redis = { incrementWindow: jest.fn().mockResolvedValue(1) };
    const guard = new RateLimitGuard(reflector, redis as any);

    await expect(guard.canActivate(buildContext({ id: 'user-42' }))).resolves.toBe(true);
    expect(redis.incrementWindow).toHaveBeenCalledWith('ratelimit:api:unit:user-42', 60);
  });

  it('falls back to the client IP for anonymous requests', async () => {
    const reflector = { getAllAndOverride: () => options } as unknown as Reflector;
    const redis = { incrementWindow: jest.fn().mockResolvedValue(1) };
    const guard = new RateLimitGuard(reflector, redis as any);

    await guard.canActivate(buildContext(undefined, '198.51.100.7'));
    expect(redis.incrementWindow).toHaveBeenCalledWith('ratelimit:api:unit:198.51.100.7', 60);
  });

  it('returns 429 after the window limit is exceeded', async () => {
    const reflector = { getAllAndOverride: () => options } as unknown as Reflector;
    const redis = { incrementWindow: jest.fn().mockResolvedValue(2) };
    const guard = new RateLimitGuard(reflector, redis as any);

    await expect(guard.canActivate(buildContext({ id: 'user-42' }))).rejects.toBeInstanceOf(
      HttpException,
    );
  });

  it('bypasses RedisService-shaped providers in Jest unless ENABLE_RATE_LIMIT_IN_TEST is true', async () => {
    const reflector = { getAllAndOverride: () => options } as unknown as Reflector;
    const redis = {
      incrementWindow: jest.fn().mockResolvedValue(2),
      isOptionalUnitTestBypass: jest.fn().mockReturnValue(false),
    };
    const guard = new RateLimitGuard(reflector, redis as any);
    const prevFlag = process.env.ENABLE_RATE_LIMIT_IN_TEST;

    try {
      delete process.env.ENABLE_RATE_LIMIT_IN_TEST;
      await expect(guard.canActivate(buildContext({ id: 'user-42' }))).resolves.toBe(true);
      expect(redis.incrementWindow).not.toHaveBeenCalled();

      process.env.ENABLE_RATE_LIMIT_IN_TEST = 'true';
      await expect(guard.canActivate(buildContext({ id: 'user-42' }))).rejects.toBeInstanceOf(
        HttpException,
      );
      expect(redis.incrementWindow).toHaveBeenCalledTimes(1);
    } finally {
      if (prevFlag === undefined) {
        delete process.env.ENABLE_RATE_LIMIT_IN_TEST;
      } else {
        process.env.ENABLE_RATE_LIMIT_IN_TEST = prevFlag;
      }
    }
  });
});