import { Redis } from 'ioredis';
import * as Y from 'yjs';
import { prisma } from './auth.js';
import { yDocToProseMirrorAstAndMd } from './serializer.js';

export class PersistenceManager {
  private timers: Map<string, NodeJS.Timeout> = new Map();
  private firstChangeTimes: Map<string, number> = new Map();
  private redisClient: Redis | null = null;
  private debounceMs: number;
  private maxWaitMs: number;

  constructor(options?: { debounceMs?: number; maxWaitMs?: number; redisUrl?: string }) {
    this.debounceMs = options?.debounceMs ?? 2000;
    this.maxWaitMs = options?.maxWaitMs ?? 10000;
    const redisUrl = options?.redisUrl || process.env.REDIS_URL || 'redis://localhost:6379';
    try {
      this.redisClient = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.redisClient.on('error', () => {}); // swallow unhandled in disconnected state
    } catch {
      this.redisClient = null;
    }
  }

  public setRedisClient(client: any) {
    this.redisClient = client;
  }

  public getDebounceMs(): number {
    return this.debounceMs;
  }

  public setDebounceMs(ms: number) {
    this.debounceMs = ms;
  }

  public getMaxWaitMs(): number {
    return this.maxWaitMs;
  }

  public setMaxWaitMs(ms: number) {
    this.maxWaitMs = ms;
  }

  public cancelPending(docId: string): void {
    if (this.timers.has(docId)) {
      clearTimeout(this.timers.get(docId)!);
      this.timers.delete(docId);
    }
    this.firstChangeTimes.delete(docId);
  }

  public handleDocumentChange(docId: string, ydoc: Y.Doc): void {
    const now = Date.now();
    const firstChange = this.firstChangeTimes.get(docId) ?? now;
    if (!this.firstChangeTimes.has(docId)) {
      this.firstChangeTimes.set(docId, firstChange);
    }

    const elapsed = now - firstChange;
    if (elapsed >= this.maxWaitMs) {
      if (this.timers.has(docId)) {
        clearTimeout(this.timers.get(docId)!);
        this.timers.delete(docId);
      }
      this.firstChangeTimes.delete(docId);
      this.saveDocument(docId, ydoc);
      return;
    }

    if (this.timers.has(docId)) {
      clearTimeout(this.timers.get(docId)!);
    }

    const remaining = this.maxWaitMs - elapsed;
    const delay = Math.min(this.debounceMs, remaining);

    const timer = setTimeout(async () => {
      this.timers.delete(docId);
      this.firstChangeTimes.delete(docId);
      await this.saveDocument(docId, ydoc);
    }, delay);

    this.timers.set(docId, timer);
  }

  public async saveDocument(docId: string, ydoc: Y.Doc): Promise<void> {
    const { ast, md } = yDocToProseMirrorAstAndMd(ydoc);
    try {
      await (prisma as any).$transaction(async (tx: any) => {
        await tx.document.update({
          where: { id: docId },
          data: {
            contentAst: ast,
            contentMd: md,
            updatedAt: new Date(),
          },
        });
      });

      if (this.redisClient && (this.redisClient.status === 'ready' || this.redisClient.status === 'connect')) {
        await this.redisClient.publish(
          'channel:doc:index',
          JSON.stringify({ docId, updatedAt: new Date().toISOString() }),
        );
      }
    } catch (err) {
      console.error(`Failed to persist document ${docId}:`, err);
    }
  }

  public async flushNow(docId: string, ydoc: Y.Doc): Promise<void> {
    if (this.timers.has(docId)) {
      clearTimeout(this.timers.get(docId)!);
      this.timers.delete(docId);
    }
    this.firstChangeTimes.delete(docId);
    await this.saveDocument(docId, ydoc);
  }

  public cleanup(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.firstChangeTimes.clear();
    if (this.redisClient && this.redisClient.status !== 'end') {
      try {
        this.redisClient.disconnect();
      } catch {}
    }
  }
}

export const persistenceManager = new PersistenceManager();
