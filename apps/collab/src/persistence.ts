import { Redis } from 'ioredis';
import * as Y from 'yjs';
import { prisma } from './auth.js';
import { proseMirrorAstToYDoc, yDocToProseMirrorAstAndMd } from './serializer.js';

const YJS_STATE_KEY = '_syncnoteYjsState';

export class PersistenceManager {
  private timers: Map<string, NodeJS.Timeout> = new Map();
  private redisClient: Redis | null = null;
  private debounceMs: number;
  private saves = new Map<string, Promise<void>>();
  private revisions = new WeakMap<Y.Doc, string | null>();

  public bindDocument(target: Y.Doc, loaded: Y.Doc): void {
    this.revisions.set(target, this.revisions.get(loaded) ?? null);
  }

  constructor(options?: { debounceMs?: number; redisUrl?: string }) {
    this.debounceMs = options?.debounceMs ?? 2000;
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

  public handleDocumentChange(docId: string, ydoc: Y.Doc): void {
    if (this.timers.has(docId)) {
      clearTimeout(this.timers.get(docId)!);
    }

    const timer = setTimeout(async () => {
      this.timers.delete(docId);
      try {
        await this.saveDocument(docId, ydoc);
      } catch (err) {
        console.error(`Failed to persist document ${docId}:`, err);
      }
    }, this.debounceMs);

    this.timers.set(docId, timer);
  }

  public async loadDocument(docId: string): Promise<Y.Doc> {
    const record = await prisma.document.findUnique({
      where: { id: docId },
      select: { contentAst: true, contentMd: true, isDeleted: true },
    });
    if (!record || record.isDeleted) throw new Error('Document not found or deleted');
    const ast = record.contentAst as any;
    const state = ast?.[YJS_STATE_KEY];
    if (state !== undefined) {
      if (typeof state !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(state) || !state) {
        throw new Error('Invalid stored Yjs state');
      }
      const ydoc = new Y.Doc();
      Y.applyUpdate(ydoc, Buffer.from(state, 'base64'));
      this.revisions.set(ydoc, ast?._syncnoteResetId ?? null);
      return ydoc;
    }
    if ((!ast?.content || ast.content.length === 0) && record.contentMd) {
      throw new Error('Document has Markdown content but no recoverable AST');
    }
    const ydoc = proseMirrorAstToYDoc(ast);
    this.revisions.set(ydoc, ast?._syncnoteResetId ?? null);
    return ydoc;
  }

  public async saveDocument(docId: string, ydoc: Y.Doc): Promise<void> {
    // Capture a consistent snapshot before waiting for earlier writes.
    const { ast, md } = yDocToProseMirrorAstAndMd(ydoc);
    const contentAst = { ...ast, [YJS_STATE_KEY]: Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString('base64') };
    const previous = this.saves.get(docId) || Promise.resolve();
    const save = previous.catch(() => {}).then(async () => {
      await (prisma as any).$transaction(async (tx: any) => {
        // Serialize saves with REST restores on the same row. A queued save from
        // the previous room must never overwrite a newly restored revision.
        const rows = await tx.$queryRaw`SELECT content_ast, is_deleted FROM document WHERE id = ${docId} FOR UPDATE`;
        const current = rows[0];
        if (!current || current.is_deleted) throw new Error('Document not found or deleted');
        const revision = current.content_ast?._syncnoteResetId ?? null;
        if (revision !== (this.revisions.get(ydoc) ?? null)) return;
        if (revision) (contentAst as any)._syncnoteResetId = revision;
        await tx.document.update({
          where: { id: docId },
          data: {
            contentAst,
            contentMd: md,
            updatedAt: new Date(),
          },
        });
      });

      try {
        if (this.redisClient?.status === 'wait') await this.redisClient.connect();
        if (this.redisClient?.status === 'ready') await this.redisClient.publish(
          'channel:doc:index',
          JSON.stringify({ docId, updatedAt: new Date().toISOString() }),
        );
      } catch (err) {
        console.warn(`Failed to notify search index for document ${docId}:`, err);
      }
    });
    this.saves.set(docId, save);
    try {
      await save;
    } finally {
      if (this.saves.get(docId) === save) this.saves.delete(docId);
    }
  }

  public async flushNow(docId: string, ydoc: Y.Doc): Promise<void> {
    if (this.timers.has(docId)) {
      clearTimeout(this.timers.get(docId)!);
      this.timers.delete(docId);
    }
    await this.saveDocument(docId, ydoc);
  }

  public cleanup(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    if (this.redisClient && this.redisClient.status !== 'end') {
      try {
        this.redisClient.disconnect();
      } catch {}
    }
  }
}

export const persistenceManager = new PersistenceManager();
