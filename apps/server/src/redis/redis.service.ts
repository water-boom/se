import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private client: Redis;

  constructor(private readonly configService: ConfigService) {
    const redisUrl =
      this.configService.get<string>('REDIS_URL') || 'redis://localhost:6379';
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
      // Allow running in offline/mock environment during tests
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

  async set(key: string, value: string, ...args: any[]): Promise<any> {
    return (this.client as any).set(key, value, ...args);
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async del(key: string): Promise<number> {
    return this.client.del(key);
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

  async eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<any> {
    return (this.client as any).eval(script, numKeys, ...args);
  }
}
