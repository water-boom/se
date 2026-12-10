import { Redis } from 'ioredis';
import { Connection } from '@hocuspocus/server';
import { resolveRedisConnectionUrl } from '@syncnote/shared';
import * as Y from 'yjs';
import { prisma } from './auth.js';
import { proseMirrorAstToYDoc, yDocToProseMirrorAstAndMd } from './serializer.js';

const LEGACY_YJS_STATE_KEY = '_syncnoteYjsState';

export class PersistenceManager {
  private timers: Map<string, NodeJS.Timeout> = new Map();
  private redisClient: Redis | null = null;
  private debounceMs: number;
  private saves = new Map<string, Promise<void | false>>();
  private revisions = new WeakMap<Y.Doc, string | null>();
  private acceptedUpdates = new WeakMap<Y.Doc, Uint8Array>();

  public bindDocument(target: Y.Doc, loaded: Y.Doc): void {
    this.revisions.set(target, this.revisions.get(loaded) ?? null);
    target.on('update', (_update, origin) => {
      if (origin instanceof Connection && !origin.readOnly) {
        this.recordAcceptedState(target);
      }
    });
  }

  public recordAcceptedState(doc: Y.Doc): void {
    this.acceptedUpdates.set(doc, Y.encodeStateAsUpdate(doc));
  }

  constructor(options?: { debounceMs?: number; redisUrl?: string }) {
    this.debounceMs = options?.debounceMs ?? 2000;
    const redisUrl = options?.redisUrl || resolveRedisConnectionUrl(process.env);
    try {
      this.redisClient = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.redisClient.on('error', () => {});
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
      select: {
        contentAst: true,
        contentMd: true,
        isDeleted: true,
        collabState: {
          select: {
            yjsState: true,
            collabRevision: true,
          },
        },
      },
    });
    if (!record || record.isDeleted) throw new Error('Document not found or deleted');

    const ast = record.contentAst as any;
    const collabState = (record as any).collabState;

    if (collabState?.yjsState) {
      const stateBytes = Buffer.from(collabState.yjsState);
      if (stateBytes.length === 0) throw new Error('Invalid stored Yjs state');
      const ydoc = new Y.Doc();
      Y.applyUpdate(ydoc, stateBytes);
      this.revisions.set(ydoc, collabState.collabRevision ?? null);
      return ydoc;
    }

    // Legacy fallback if older rows still contain inline base64 Yjs payload
    const legacyState = ast?.[LEGACY_YJS_STATE_KEY];
    if (legacyState !== undefined) {
      if (
        typeof legacyState !== 'string' ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(legacyState) ||
        !legacyState
      ) {
        throw new Error('Invalid stored Yjs state');
      }
      const ydoc = new Y.Doc();
      Y.applyUpdate(ydoc, Buffer.from(legacyState, 'base64'));
      this.revisions.set(ydoc, collabState?.collabRevision ?? ast?._syncnoteResetId ?? null);
      return ydoc;
    }

    if ((!ast?.content || ast.content.length === 0) && record.contentMd) {
      throw new Error('Document has Markdown content but no recoverable AST');
    }

    const cleanAst = { ...(ast || { type: 'doc', content: [] }) };
    delete cleanAst._syncnoteYjsState;
    delete cleanAst._syncnoteResetId;

    const ydoc = proseMirrorAstToYDoc(cleanAst);
    this.revisions.set(ydoc, collabState?.collabRevision ?? ast?._syncnoteResetId ?? null);
    return ydoc;
  }

  public async saveDocument(docId: string, ydoc: Y.Doc): Promise<void | false> {
    const { ast, md } = yDocToProseMirrorAstAndMd(ydoc);
    const yjsStateBytes = Buffer.from(Y.encodeStateAsUpdate(ydoc));
    const accepted = this.acceptedUpdates.get(ydoc);
    const previous = this.saves.get(docId) || Promise.resolve();
    const save = previous
      .catch(() => {})
      .then(async () => {
        let skipped = false;
        await (prisma as any).$transaction(async (tx: any) => {
          const rows = await tx.$queryRaw`
            SELECT d.is_deleted, d.is_locked, cs.collab_revision, cs.yjs_state
            FROM document d
            LEFT JOIN document_collab_state cs ON cs.doc_id = d.id
            WHERE d.id = ${docId}
            FOR UPDATE OF d
          `;
          const current = rows[0];
          if (!current || current.is_deleted) {
            throw new Error('Document not found or deleted');
          }
          const revision = current.collab_revision ?? null;
          if (revision !== (this.revisions.get(ydoc) ?? null)) {
            skipped = true;
            return;
          }

          let savedAst = ast;
          let savedMd = md;
          let savedBytes = yjsStateBytes;
          if (current.is_locked) {
            if (!accepted || !this.acceptedUpdates.has(ydoc)) {
              skipped = true;
              return;
            }
            // Only state captured during an admitted edit may cross the lock boundary.
            const snapshot = new Y.Doc();
            try {
              if (current.yjs_state) Y.applyUpdate(snapshot, current.yjs_state);
              Y.applyUpdate(snapshot, accepted);
              ({ ast: savedAst, md: savedMd } = yDocToProseMirrorAstAndMd(snapshot));
              savedBytes = Buffer.from(Y.encodeStateAsUpdate(snapshot));
            } finally {
              snapshot.destroy();
            }
          }

          await tx.document.update({
            where: { id: docId },
            data: {
              contentAst: savedAst,
              contentMd: savedMd,
              updatedAt: new Date(),
            },
          });

          if (tx.documentCollabState?.upsert) {
            await tx.documentCollabState.upsert({
              where: { docId },
              create: {
                docId,
                yjsState: savedBytes,
                ...(revision ? { collabRevision: revision } : {}),
              },
              update: {
                yjsState: savedBytes,
              },
            });
          }
        });

        if (skipped) return false as const;
        if (accepted && this.acceptedUpdates.get(ydoc) === accepted) {
          this.acceptedUpdates.delete(ydoc);
        }

        try {
          if (this.redisClient?.status === 'wait') await this.redisClient.connect();
          if (this.redisClient?.status === 'ready') {
            await this.redisClient.publish(
              'channel:doc:index',
              JSON.stringify({ docId, updatedAt: new Date().toISOString() }),
            );
          }
        } catch (err) {
          console.warn(`Failed to notify search index for document ${docId}:`, err);
        }
        return undefined;
      });

    this.saves.set(docId, save);
    try {
      return await save;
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
