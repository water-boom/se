import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { resolveRedisConnectionUrl } from '@syncnote/shared';
import Redis from 'ioredis';

const ATOMIC_INCR_WITH_TTL_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
else
  local ttl = redis.call('TTL', KEYS[1])
  if ttl < 0 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
  end
end
return current
`;

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private client: Redis;

  constructor(private readonly configService: ConfigService) {
    const redisUrl = resolveRedisConnectionUrl({
      REDIS_URL: this.configService.get<string>('REDIS_URL'),
      REDIS_HOST: this.configService.get<string>('REDIS_HOST'),
      REDIS_PORT: this.configService.get<string>('REDIS_PORT'),
      REDIS_PASSWORD: this.configService.get<string>('REDIS_PASSWORD'),
    });
    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
    this.client.on('error', () => {});
  }

  async onModuleInit() {
    try {
      await this.client.connect();
    } catch {
      // Allow booting in Redis-less test environments; runtime checks enforce fail-closed in production.
    }
  }

  async onModuleDestroy() {
    try {
      if (this.client.status !== 'end') {
        this.client.disconnect();
      }
    } catch {}
  }

  getClient(): Redis {
    return this.client;
  }

  setClient(customClient: any): void {
    this.client = customClient;
  }

  isReady(): boolean {
    return this.client?.status === 'ready';
  }

  /** True only when Jest runs without an active Redis daemon and without a custom mock client. */
  isOptionalUnitTestBypass(): boolean {
    return (
      Boolean(process.env.JEST_WORKER_ID) &&
      typeof this.client?.status === 'string' &&
      this.client.status !== 'ready'
    );
  }

  async set(key: string, value: string, ...args: any[]): Promise<any> {
    return (this.client as any).set(key, value, ...args);
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async del(key: string): Promise<number> {
    return this.client.del(key);
  }

  async delByPrefix(prefix: string): Promise<number> {
    const clientAny = this.client as any;
    if (typeof clientAny.scan !== 'function') return 0;
    let cursor = '0';
    let removed = 0;
    do {
      const [nextCursor, keys] = await clientAny.scan(
        cursor,
        'MATCH',
        `${prefix}*`,
        'COUNT',
        100,
      );
      cursor = nextCursor;
      if (Array.isArray(keys) && keys.length > 0) {
        removed += await this.client.del(...keys);
      }
    } while (cursor !== '0');
    return removed;
  }

  async expire(key: string, seconds: number): Promise<number> {
    return this.client.expire(key, seconds);
  }

  async ttl(key: string): Promise<number> {
    return this.client.ttl(key);
  }

  async publish(channel: string, message: string): Promise<number> {
    return this.client.publish(channel, message);
  }

  /** Atomically increment a rate-limit counter with expiry. */
  async incrementWindow(key: string, ttlSeconds: number): Promise<number> {
    const clientAny = this.client as any;
    if (typeof clientAny?.eval === 'function') {
      const count = await clientAny.eval(
        ATOMIC_INCR_WITH_TTL_LUA,
        1,
        key,
        String(ttlSeconds),
      );
      return Number(count);
    }
    if (typeof clientAny?.incr === 'function') {
      const count = Number(await clientAny.incr(key));
      if (count === 1) {
        await this.client.expire(key, ttlSeconds);
      }
      return count;
    }
    const existing = await this.client.get(key);
    const next = (existing ? parseInt(existing, 10) || 0 : 0) + 1;
    await (this.client as any).set(key, String(next), 'EX', ttlSeconds);
    return next;
  }
}
