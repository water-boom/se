import { createHash } from 'node:crypto';
import { Redis } from 'ioredis';
import type { Prisma } from '@prisma/client';
import { Connection } from '@hocuspocus/server';
import { resolveRedisConnectionUrl } from '@syncnote/shared';
import * as Y from 'yjs';
import { prisma } from './auth.js';
import { proseMirrorAstToYDoc, yDocToProseMirrorAstAndMd } from './serializer.js';

const LEGACY_YJS_STATE_KEY = '_syncnoteYjsState';

function deterministicSeedClientId(docId: string, revision: string): number {
  const digest = createHash('sha256').update(`${docId}\0${revision}`).digest();
  // Positive 31-bit integer so all replicas derive identical Yjs item IDs for frozen AST seeds.
  return (digest.readUInt32BE(0) & 0x7fffffff) || 1;
}
const loadFields = {
  contentAst: true,
  contentMd: true,
  isDeleted: true,
  isLocked: true,
  collabState: { select: { yjsState: true, collabRevision: true } },
} as const;
type LoadedDocument = Prisma.DocumentGetPayload<{ select: typeof loadFields }>;

/** Match the revision advertised by the REST document and checked at WS authentication. */
function sourceOf(record: LoadedDocument) {
  const ast = record.contentAst as Record<string, unknown> | null;
  const resetId = ast?._syncnoteResetId;
  const revision = record.collabState?.collabRevision ||
    (typeof resetId === 'string' && resetId) || 'initial';
  let bytes = record.collabState?.yjsState;
  const legacy = ast?.[LEGACY_YJS_STATE_KEY];
  if (!bytes && legacy !== undefined) {
    if (typeof legacy !== 'string' || !legacy ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(legacy)) {
      throw new Error('Invalid stored Yjs state');
    }
    bytes = Buffer.from(legacy, 'base64');
  }
  if (bytes && !bytes.length) throw new Error('Invalid stored Yjs state');
  if (!bytes && (!Array.isArray(ast?.content) || !ast.content.length) && record.contentMd) {
    throw new Error('Document has Markdown content but no recoverable AST');
  }
  return { ast, revision, bytes };
}

export class PersistenceManager {
  private timers: Map<string, NodeJS.Timeout> = new Map();
  private redisClient: Redis | null = null;
  private debounceMs: number;
  private saves = new Map<string, Promise<void | false>>();
  private revisions = new WeakMap<Y.Doc, string | null>();
  private acceptedUpdates = new WeakMap<Y.Doc, Uint8Array>();
  // A frozen AST-only room cannot publish a seed until an edit after unlocking.
  private frozenSeeds = new WeakMap<Y.Doc, Buffer>();

  public bindDocument(target: Y.Doc, loaded: Y.Doc): void {
    this.revisions.set(target, this.revisions.get(loaded) ?? null);
    const frozen = this.frozenSeeds.get(loaded);
    if (frozen) this.frozenSeeds.set(target, frozen);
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
    const query = { where: { id: docId }, select: loadFields };
    const record = await prisma.document.findUnique(query);
    if (!record || record.isDeleted) throw new Error('Document not found or deleted');
    const source = sourceOf(record);
    const decode = (bytes: Uint8Array) => {
      const ydoc = new Y.Doc();
      Y.applyUpdate(ydoc, bytes);
      this.revisions.set(ydoc, source.revision);
      return ydoc;
    };
    if (source.bytes) return decode(source.bytes);

    // AST conversion assigns fresh Yjs item IDs. Without a durable identity,
    // reopening a room and merging a browser's cache duplicates the entire body.
    // Lock in the same order as saving/restoring, then reread in a *new* statement
    // so a concurrent opener's committed seed wins even after a lock wait.
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM document WHERE id = ${docId} AND NOT is_deleted FOR UPDATE
      `;
      const current = rows.length ? await tx.document.findUnique(query) : null;
      if (!current || current.isDeleted) throw new Error('Document not found or deleted');
      const fresh = sourceOf(current);
      if (fresh.revision !== source.revision) throw new Error('Document revision changed during load');
      if (fresh.bytes) return decode(fresh.bytes);

      const doc = proseMirrorAstToYDoc(fresh.ast ?? { type: 'doc', content: [] }, {
        clientId: deterministicSeedClientId(docId, fresh.revision),
      });
      const bytes = Buffer.from(Y.encodeStateAsUpdate(doc));
      if (current.isLocked) {
        this.frozenSeeds.set(doc, bytes);
      } else {
        // Only the server-derived baseline, never a client edit. No document,
        // timestamp, review, version, revision or search-index mutation.
        const initialized = await tx.$executeRaw`
          INSERT INTO document_collab_state (doc_id, yjs_state, collab_revision, updated_at)
          VALUES (${docId}, ${bytes}, ${fresh.revision}, CURRENT_TIMESTAMP)
          ON CONFLICT (doc_id) DO UPDATE SET yjs_state = EXCLUDED.yjs_state
          WHERE document_collab_state.yjs_state IS NULL
            AND document_collab_state.collab_revision = EXCLUDED.collab_revision
        `;
        if (initialized !== 1) throw new Error('Document identity changed during initialization');
      }
      this.revisions.set(doc, fresh.revision);
      return doc;
    });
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
        let unchanged = false;
        await (prisma as any).$transaction(async (tx: any) => {
          const frozen = this.frozenSeeds.get(ydoc);
          if (frozen) {
            if (!accepted && frozen.equals(yjsStateBytes)) {
              skipped = true;
              return;
            }
            // A seed transaction updates only the joined row. Take the parent
            // lock first so the join below cannot read a pre-wait snapshot.
            await tx.$queryRaw`SELECT id FROM document WHERE id = ${docId} FOR UPDATE`;
          }
          const rows = await tx.$queryRaw`
            SELECT d.is_deleted, d.is_locked, cs.yjs_state,
                   COALESCE(cs.collab_revision, NULLIF(d.content_ast ->> '_syncnoteResetId', ''), 'initial') AS collab_revision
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

          if (frozen && current.yjs_state) {
            // A different replica initialized the page after unlock.
            // Never overwrite its persisted state from a stale frozen room.
            throw new Error('Document was initialized in another room after unlock; reload required');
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

          // An idle room can be flushed during shutdown. Do not make a read
          // look like a new edit, or reserialize review evidence unnecessarily.
          if (current.yjs_state && savedBytes.equals(current.yjs_state)) {
            unchanged = true;
            return;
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
        this.frozenSeeds.delete(ydoc);
        if (accepted && this.acceptedUpdates.get(ydoc) === accepted) {
          this.acceptedUpdates.delete(ydoc);
        }
        if (unchanged) return;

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

  public async flushNow(docId: string, ydoc: Y.Doc): Promise<void | false> {
    if (this.timers.has(docId)) {
      clearTimeout(this.timers.get(docId)!);
      this.timers.delete(docId);
    }
    return await this.saveDocument(docId, ydoc);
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
