import { Server, Hocuspocus } from '@hocuspocus/server';
import { Redis as HocuspocusRedis } from '@hocuspocus/extension-redis';
import { DocPermission, resolveRedisConnectionUrl } from '@syncnote/shared';
import dotenv from 'dotenv';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { Redis } from 'ioredis';
import { CollaborationControl } from './control.js';
import * as Y from 'yjs';
import {
  checkDocAccess,
  createJwtToken,
  prisma,
  setCustomPermissionChecker,
  setPrismaClient,
  setCustomSessionChecker,
  isSessionActive,
  validateJwtConfiguration,
  verifyJwtToken,
} from './auth.js';
import { persistenceManager, PersistenceManager } from './persistence.js';
import { yDocToProseMirrorAstAndMd } from './serializer.js';

// 根目录 .env 是唯一配置真源；保留包内 .env 作为本地兜底（不覆盖已加载值）。
dotenv.config({
  path: resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env'),
});
dotenv.config();

const port = Number(process.env.COLLAB_PORT) || 1234;
const SESSION_CHECK_INTERVAL_MS = 5000;
const SAVED_STATE_TTL_S = 3600;
const drainingServers = new WeakSet<Hocuspocus>();

function buildRedisExtension(): HocuspocusRedis | null {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
    return null;
  }
  try {
    const rawUrl = resolveRedisConnectionUrl(process.env);
    const parsed = new URL(rawUrl);
    return new HocuspocusRedis({
      host: parsed.hostname || 'localhost',
      port: Number(parsed.port) || 6379,
      ...(parsed.password
        ? { options: { password: decodeURIComponent(parsed.password) } }
        : {}),
      prefix: 'syncnote:collab',
    });
  } catch (err) {
    console.warn('Failed to initialize Hocuspocus Redis extension:', err);
    return null;
  }
}

function extractAuthContext(payload: any) {
  const isShare = payload.tokenType === 'share';
  const sharePayload = isShare ? payload : undefined;
  const userId = payload.sub;
  const user = {
    id: userId || (payload.shareToken ? `guest_${payload.shareToken}` : 'guest'),
    email: payload.email || 'guest@syncnote.share',
    username: payload.username || (isShare ? '外链访客' : '用户'),
  };
  return { isShare, sharePayload, userId, user };
}

export async function validateActiveShareConnections(
  instance: Pick<Hocuspocus, 'documents'>,
): Promise<void> {
  const checks = new Map<string, Promise<DocPermission>>();
  const tasks: Promise<void>[] = [];
  for (const [docId, document] of instance.documents) {
    for (const connection of document.getConnections()) {
      const sharePayload = connection.context?.sharePayload;
      const sessionPayload = connection.context?.sessionPayload;
      if (!sharePayload && sessionPayload) {
        tasks.push(
          isSessionActive(sessionPayload)
            .then((active) => {
              if (!active) {
                connection.close({ code: 4403, reason: 'Session revoked or expired' });
              }
            })
            .catch(() =>
              connection.close({
                code: 4403,
                reason: 'Session authorization unavailable',
              }),
            ),
        );
        continue;
      }
      if (!sharePayload) continue;
      const key = JSON.stringify([
        docId,
        sharePayload.shareToken,
        sharePayload.exp,
        sharePayload.permission,
        sharePayload.allowExport,
      ]);
      if (!checks.has(key)) {
        checks.set(key, checkDocAccess(docId, undefined, sharePayload));
      }
      tasks.push(
        checks
          .get(key)!
          .then((permission) => {
            if (permission === DocPermission.NONE) {
              connection.close({ code: 4403, reason: 'Share link revoked or expired' });
            }
          })
          .catch(() =>
            connection.close({
              code: 4403,
              reason: 'Share authorization unavailable',
            }),
          ),
      );
    }
  }
  await Promise.all(tasks);
}

export function createCollabServer(
  customPort?: number,
  store: Pick<PersistenceManager, 'loadDocument' | 'saveDocument'> &
    Partial<Pick<PersistenceManager, 'bindDocument' | 'flushNow'>> = persistenceManager,
  sharedRedis?: Redis,
) {
  let shareValidationTimer: ReturnType<typeof setInterval> | undefined;
  let checkingShares = false;
  const control = new CollaborationControl(() => prisma);
  let controlRedis: Redis | undefined = sharedRedis;
  let subscriber: Redis | undefined;
  const localSavedStates = new Map<string, string>();
  const retrySaveCooldowns = new Map<string, number>();

  const savedStateRedisKey = (docId: string) => `collab:saved_state:${docId}`;

  const setSavedState = async (docId: string, stateJson: string): Promise<void> => {
    localSavedStates.set(docId, stateJson);
    if (controlRedis && (controlRedis as any).status === 'ready') {
      await (controlRedis as any)
        .set(savedStateRedisKey(docId), stateJson, 'EX', SAVED_STATE_TTL_S)
        .catch(() => {});
    }
  };

  const getSavedState = async (docId: string): Promise<string | undefined> => {
    if (controlRedis && (controlRedis as any).status === 'ready') {
      const fromRedis = await (controlRedis as any)
        .get(savedStateRedisKey(docId))
        .catch(() => null);
      if (fromRedis) return fromRedis;
    }
    return localSavedStates.get(docId);
  };

  const deleteSavedState = async (docId: string): Promise<void> => {
    localSavedStates.delete(docId);
    if (controlRedis && (controlRedis as any).status === 'ready') {
      await (controlRedis as any).del(savedStateRedisKey(docId)).catch(() => {});
    }
  };

  const savedStateMessage = (doc: Y.Doc) => {
    const snapshot = Y.snapshot(doc);
    return JSON.stringify({
      type: 'DOCUMENT_SAVED',
      stateVector: Array.from(Y.encodeStateVector(snapshot.sv)),
      snapshot: Array.from(Y.encodeSnapshot(snapshot)),
    });
  };
  const redisExtension = buildRedisExtension();

  const instance = Server.configure({
    port: customPort ?? port,
    timeout: 30000,
    debounce: 2000,
    // 禁用 Hocuspocus 默认信号抢杀，由 gracefulShutdownCollabServer 统一先落盘再销毁实例
    stopOnSignals: false,
    ...(redisExtension ? { extensions: [redisExtension] } : {}),
    async onListen(data) {
      if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
        if (!controlRedis) {
          controlRedis = new Redis(resolveRedisConnectionUrl(process.env));
        }
        subscriber = controlRedis.duplicate();
        controlRedis.on('error', (err) =>
          console.error('Collaboration control unavailable:', err.message),
        );
        subscriber.on('error', (err) =>
          console.error('Collaboration subscriber unavailable:', err.message),
        );
        await subscriber.subscribe(
          'channel:doc:lock',
          'channel:doc:unlock',
          'channel:doc:reset',
          'channel:doc:acl_changed',
          'channel:ws:member_removed',
        );
        subscriber.on('message', (channel, payload) => {
          void control.handleEvent(data.instance, channel, payload).catch(console.error);
        });
      }
      shareValidationTimer = setInterval(() => {
        if (checkingShares) return;
        checkingShares = true;
        void validateActiveShareConnections(data.instance)
          .catch((error) => console.error('Failed to check active share connections:', error))
          .finally(() => {
            checkingShares = false;
          });
      }, SESSION_CHECK_INTERVAL_MS);
      shareValidationTimer.unref();

      const wsServer = (data.instance as any).server?.webSocketServer;
      if (wsServer) {
        wsServer.on('connection', async (ws: any, request: any) => {
          try {
            const url = new URL(request.url || '', 'http://127.0.0.1');
            const hasQuery = url.searchParams.has('token') || url.searchParams.has('docId');

            if (hasQuery) {
              const token = url.searchParams.get('token');
              const docId =
                url.searchParams.get('docId') ||
                (url.pathname.length > 1 ? url.pathname.slice(1) : '');

              if (!token) {
                ws.close(4403, 'Forbidden: Missing access token');
                return;
              }

              const payload = verifyJwtToken(token);
              if (!payload || !(await isSessionActive(payload))) {
                ws.close(4403, 'Forbidden: Invalid or expired access token');
                return;
              }

              if (docId) {
                const { sharePayload, userId } = extractAuthContext(payload);
                const permission = await checkDocAccess(docId, userId, sharePayload);
                if (permission === DocPermission.NONE) {
                  ws.close(4403, 'Forbidden: No permission to access document');
                  return;
                }
              }
            }
          } catch {
            ws.close(4403, 'Forbidden');
          }
        });
      }
    },
    async onDestroy() {
      if (shareValidationTimer) clearInterval(shareValidationTimer);
      subscriber?.disconnect();
      if (!sharedRedis) {
        controlRedis?.disconnect();
      }
    },
    async onConnect(data) {
      const token = data.requestParameters.get('token');
      const docId = data.documentName || data.requestParameters.get('docId');

      if (token) {
        const payload = verifyJwtToken(token);
        if (!payload || !(await isSessionActive(payload))) {
          throw { code: 4403, reason: 'Forbidden: Invalid or expired access token' };
        }

        if (docId) {
          const { sharePayload, userId, user } = extractAuthContext(payload);
          const permission = await checkDocAccess(docId, userId, sharePayload);
          if (permission === DocPermission.NONE) {
            throw { code: 4403, reason: 'Forbidden: No permission to access document' };
          }
          data.context.user = user;
          data.context.permission = permission;
          if (permission === DocPermission.READ) {
            data.connection.readOnly = true;
          }
        }
      }
    },
    async onAuthenticate(data) {
      let token = data.token || data.requestParameters.get('token');
      let requestedRevision: string | undefined;
      if (token?.startsWith('{')) {
        try {
          const credential = JSON.parse(token);
          token = typeof credential?.accessToken === 'string' ? credential.accessToken : undefined;
          requestedRevision =
            typeof credential?.revision === 'string' ? credential.revision : undefined;
        } catch {
          throw { code: 4403, reason: 'Forbidden: Malformed access token' };
        }
      }
      const docId = data.documentName || data.requestParameters.get('docId');

      if (!token) {
        throw { code: 4403, reason: 'Forbidden: Missing access token' };
      }

      const payload = verifyJwtToken(token);
      if (!payload || !(await isSessionActive(payload))) {
        throw { code: 4403, reason: 'Forbidden: Invalid or expired access token' };
      }

      const { sharePayload, userId, user } = extractAuthContext(payload);
      if (!docId) throw { code: 4403, reason: 'Forbidden: Missing document' };

      const permission = await checkDocAccess(docId, userId, sharePayload);
      if (permission === DocPermission.NONE) {
        throw { code: 4403, reason: 'Forbidden: No permission to access document' };
      }

      if (requestedRevision !== undefined) {
        const current = await prisma.document?.findUnique?.({
          where: { id: docId },
          select: {
            contentAst: true,
            collabState: { select: { collabRevision: true } },
          },
        });
        const actualRevision =
          (current as any)?.collabState?.collabRevision ||
          (current?.contentAst as any)?._syncnoteResetId ||
          'initial';
        if (
          requestedRevision !== undefined &&
          actualRevision !== (requestedRevision || 'initial')
        ) {
          throw { code: 4409, reason: 'DOCUMENT_RESTORED' };
        }
      }

      data.context.user = user;
      data.context.permission = permission || DocPermission.READ;
      data.context.sharePayload = sharePayload;
      data.context.sessionPayload = sharePayload ? undefined : payload;

      data.connection.readOnly = await control.isReadOnly(docId, userId, permission);
      if (drainingServers.has(data.instance)) data.connection.readOnly = true;

      return {
        user: data.context.user,
        permission: data.context.permission,
      };
    },
    async beforeHandleMessage(data) {
      if (!(await control.refreshConnection(data.documentName, data.connection))) {
        throw { code: 4403, reason: 'Document access revoked' };
      }
      if (drainingServers.has(data.instance)) data.connection.readOnly = true;
    },
    async onLoadDocument(data) {
      const loaded = await store.loadDocument(data.documentName);
      store.bindDocument?.(data.document, loaded);
      await setSavedState(data.documentName, savedStateMessage(loaded));
      return loaded;
    },
    async connected(data) {
      const saved = await getSavedState(data.documentName);
      if (saved) data.connectionInstance.sendStateless(saved);
    },
    async beforeUnloadDocument(data) {
      retrySaveCooldowns.delete(data.documentName);
      await deleteSavedState(data.documentName);
    },
    async onStoreDocument(data) {
      if (data.instance && data.instance.documents.get(data.documentName) !== data.document) {
        return;
      }
      const saved = savedStateMessage(data.document);
      try {
        if ((await store.saveDocument(data.documentName, data.document)) === false) return;
      } catch (error) {
        data.document.broadcastStateless(JSON.stringify({ type: 'DOCUMENT_SAVE_FAILED' }));
        throw error;
      }
      if (data.instance && data.instance.documents.get(data.documentName) !== data.document) {
        return;
      }
      await setSavedState(data.documentName, saved);
      data.document.broadcastStateless(JSON.stringify({ type: 'DOCUMENT_SAVE_RECOVERED' }));
      data.document.broadcastStateless(saved);
    },
    async onStateless(data) {
      let message: { type?: string };
      try {
        message = JSON.parse(data.payload);
      } catch {
        return;
      }
      if (message?.type !== 'RETRY_SAVE') return;
      if (drainingServers.has(instance) || data.connection.readOnly) return;
      if (instance.documents.get(data.documentName) !== data.document) return;
      if (!(await control.refreshConnection(data.documentName, data.connection))) return;
      if (data.connection.readOnly || drainingServers.has(instance)) return;

      const now = Date.now();
      const lastAttempt = retrySaveCooldowns.get(data.documentName) ?? 0;
      if (now - lastAttempt < 1000) return;
      retrySaveCooldowns.set(data.documentName, now);

      const saved = savedStateMessage(data.document);
      try {
        const res = store.flushNow
          ? await store.flushNow(data.documentName, data.document)
          : await store.saveDocument(data.documentName, data.document);
        if (res === false) return;
      } catch {
        data.document.broadcastStateless(JSON.stringify({ type: 'DOCUMENT_SAVE_FAILED' }));
        return;
      }
      if (instance.documents.get(data.documentName) !== data.document) return;
      await setSavedState(data.documentName, saved);
      data.document.broadcastStateless(JSON.stringify({ type: 'DOCUMENT_SAVE_RECOVERED' }));
      data.document.broadcastStateless(saved);
    },
  });

  const unload = instance.unloadDocument.bind(instance);
  instance.unloadDocument = async (document) => {
    if (instance.documents.get(document.name) !== document) {
      document.destroy();
      return;
    }
    await unload(document);
  };

  return instance;
}

export async function gracefulShutdownCollabServer(
  instance: Hocuspocus,
  store: Pick<PersistenceManager, 'flushNow' | 'cleanup'> = persistenceManager,
): Promise<void> {
  drainingServers.add(instance);
  const flushes: Promise<void>[] = [];
  for (const [docId, doc] of instance.documents) {
    for (const connection of doc.getConnections()) connection.readOnly = true;
    flushes.push(
      store
        .flushNow(docId, doc)
        .then(() => undefined)
        .catch((err) => {
          console.error(`Failed to flush document ${docId} during shutdown:`, err);
          doc.broadcastStateless(JSON.stringify({ type: 'DOCUMENT_SAVE_FAILED' }));
          throw err;
        }),
    );
  }
  const flushing = await Promise.allSettled(flushes);
  store.cleanup();
  await instance.destroy();
  const failures = flushing.filter(result => result.status === 'rejected');
  if (failures.length) {
    throw new AggregateError(failures.map(result => result.reason), 'Failed to flush collaboration rooms');
  }
}

export const server = createCollabServer();

export {
  checkDocAccess,
  createJwtToken,
  persistenceManager,
  PersistenceManager,
  prisma,
  setCustomPermissionChecker,
  setPrismaClient,
  setCustomSessionChecker,
  verifyJwtToken,
  yDocToProseMirrorAstAndMd,
};

if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
  validateJwtConfiguration();
  let shuttingDown = false;
  const handleSignal = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, flushing active collaboration documents...`);
    void gracefulShutdownCollabServer(server, persistenceManager)
      .then(() => process.exit(0))
      .catch((err) => {
        console.error('Error during graceful shutdown:', err);
        process.exit(1);
      });
  };
  process.once('SIGTERM', () => handleSignal('SIGTERM'));
  process.once('SIGINT', () => handleSignal('SIGINT'));

  server.listen().then(() => {
    console.log(`Noter Collab Server listening on port ${port}`);
  });
}
