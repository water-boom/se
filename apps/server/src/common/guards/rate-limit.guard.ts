import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RedisService } from '../../redis/redis.service';

export const RATE_LIMIT_KEY = 'syncnote:rate_limit';
const MAX_FALLBACK_BUCKETS = 10_000;

export interface RateLimitOptions {
  keyPrefix: string;
  limit: number;
  windowSeconds: number;
  message?: string;
}

export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_KEY, options);

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly fallbackBuckets = new Map<
    string,
    { count: number; expiresAt: number }
  >();

  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const opts = this.reflector.getAllAndOverride<RateLimitOptions>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!opts) return true;

    // 单测环境默认放行完整 RedisService 集成链路（即使本机恰好运行了 Redis），避免跨用例触发 429 假阴性；
    // 纯单元测试传入简化 mock（无 isOptionalUnitTestBypass）或显式设置 ENABLE_RATE_LIMIT_IN_TEST=true 时仍严格限流
    if (
      this.redis &&
      typeof this.redis.isOptionalUnitTestBypass === 'function' &&
      (this.redis.isOptionalUnitTestBypass() ||
        (Boolean(process.env.JEST_WORKER_ID) &&
          process.env.ENABLE_RATE_LIMIT_IN_TEST !== 'true'))
    ) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const ip = String(req?.ip || req?.socket?.remoteAddress || '127.0.0.1');
    const actor = req?.user?.id || ip;
    const key = `ratelimit:api:${opts.keyPrefix}:${actor}`;

    let count: number;
    if (this.redis && typeof this.redis.incrementWindow === 'function') {
      try {
        count = await this.redis.incrementWindow(key, opts.windowSeconds);
      } catch {
        count = this.incrementFallback(key, opts.windowSeconds);
      }
    } else {
      count = this.incrementFallback(key, opts.windowSeconds);
    }

    if (count > opts.limit) {
      throw new HttpException(
        opts.message || '请求过于频繁，请稍后再试',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }

  private incrementFallback(key: string, windowSeconds: number): number {
    const now = Date.now();
    if (this.fallbackBuckets.size >= MAX_FALLBACK_BUCKETS) {
      for (const [entryKey, entry] of this.fallbackBuckets.entries()) {
        if (entry.expiresAt <= now) {
          this.fallbackBuckets.delete(entryKey);
        }
      }
      if (this.fallbackBuckets.size >= MAX_FALLBACK_BUCKETS) {
        const oldestKey = this.fallbackBuckets.keys().next().value;
        if (oldestKey) this.fallbackBuckets.delete(oldestKey);
      }
    }

    const existing = this.fallbackBuckets.get(key);
    if (!existing || existing.expiresAt <= now) {
      this.fallbackBuckets.set(key, {
        count: 1,
        expiresAt: now + windowSeconds * 1000,
      });
      return 1;
    }
    existing.count += 1;
    return existing.count;
  }
}
