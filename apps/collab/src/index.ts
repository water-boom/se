import { Server, Hocuspocus } from '@hocuspocus/server';
import { DocPermission } from '@syncnote/shared';
import dotenv from 'dotenv';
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
  verifyJwtToken,
} from './auth.js';
import { persistenceManager, PersistenceManager } from './persistence.js';
import { yDocToProseMirrorAstAndMd } from './serializer.js';

dotenv.config();

const port = Number(process.env.COLLAB_PORT) || 1234;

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

export async function validateActiveShareConnections(instance: Pick<Hocuspocus, 'documents'>): Promise<void> {
  const checks = new Map<string, Promise<DocPermission>>();
  const tasks: Promise<void>[] = [];
  for (const [docId, document] of instance.documents) {
    for (const connection of document.getConnections()) {
      const sharePayload = connection.context?.sharePayload;
      const sessionPayload = connection.context?.sessionPayload;
      if (!sharePayload && sessionPayload) {
        tasks.push(isSessionActive(sessionPayload).then((active) => {
          if (!active) connection.close({ code: 4403, reason: 'Session revoked or expired' });
        }).catch(() => connection.close({ code: 4403, reason: 'Session authorization unavailable' })));
        continue;
      }
      if (!sharePayload) continue;
      const key = JSON.stringify([docId, sharePayload.shareToken, sharePayload.exp, sharePayload.permission, sharePayload.allowExport]);
      if (!checks.has(key)) checks.set(key, checkDocAccess(docId, undefined, sharePayload));
      tasks.push(checks.get(key)!.then((permission) => {
        if (permission === DocPermission.NONE) connection.close({ code: 4403, reason: 'Share link revoked or expired' });
      }).catch(() => connection.close({ code: 4403, reason: 'Share authorization unavailable' })));
    }
  }
  await Promise.all(tasks);
}

export function createCollabServer(
  customPort?: number,
  store: Pick<PersistenceManager, 'loadDocument' | 'saveDocument'> & Partial<Pick<PersistenceManager, 'bindDocument'>> = persistenceManager,
) {
  let shareValidationTimer: ReturnType<typeof setInterval> | undefined;
  let checkingShares = false;
  let control: CollaborationControl | undefined;
  let controlRedis: Redis | undefined;
  let subscriber: Redis | undefined;
  const savedVectors = new Map<string, number[]>();
  const instance = Server.configure({
    port: customPort ?? port,
    timeout: 30000,
    debounce: 2000,
    async onListen(data) {
      if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
        controlRedis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
        subscriber = controlRedis.duplicate();
        controlRedis.on('error', (err) => console.error('Collaboration control unavailable:', err.message));
        subscriber.on('error', (err) => console.error('Collaboration subscriber unavailable:', err.message));
        control = new CollaborationControl(controlRedis, prisma);
        await subscriber.subscribe('channel:doc:lock', 'channel:doc:unlock', 'channel:doc:reset');
        subscriber.on('message', (channel, payload) => {
          void control!.handleEvent(data.instance, channel, payload).catch(console.error);
        });
      }
      shareValidationTimer = setInterval(() => {
        if (checkingShares) return;
        checkingShares = true;
        void (control ? control.reconcile(data.instance) : validateActiveShareConnections(data.instance))
          .catch((error) => console.error('Failed to check active share connections:', error))
          .finally(() => { checkingShares = false; });
      }, 1000);
      shareValidationTimer.unref();
      const wsServer = (data.instance as any).server?.webSocketServer;
      if (wsServer) {
        wsServer.on('connection', async (ws: any, request: any) => {
          try {
            const url = new URL(request.url || '', 'http://127.0.0.1');
            const hasQuery = url.searchParams.has('token') || url.searchParams.has('docId');

            // If the client connected with explicit URL query parameters, enforce handshake auth eagerly
            if (hasQuery) {
              const token = url.searchParams.get('token');
              const docId = url.searchParams.get('docId') || (url.pathname.length > 1 ? url.pathname.slice(1) : '');

              if (!token) {
                ws.close(4403, 'Forbidden: Missing access token');
                return;
              }

              const payload = verifyJwtToken(token);
              if (!payload || !await isSessionActive(payload)) {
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
      controlRedis?.disconnect();
    },
    async onConnect(data) {
      const token = data.requestParameters.get('token');
      const docId = data.documentName || data.requestParameters.get('docId');

      if (token) {
        const payload = verifyJwtToken(token);
        if (!payload || !await isSessionActive(payload)) {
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
        const credential = JSON.parse(token);
        token = credential.accessToken;
        requestedRevision = credential.revision;
      }
      const docId = data.documentName || data.requestParameters.get('docId');

      if (!token) {
        throw { code: 4403, reason: 'Forbidden: Missing access token' };
      }

      const payload = verifyJwtToken(token);
      if (!payload || !await isSessionActive(payload)) {
        throw { code: 4403, reason: 'Forbidden: Invalid or expired access token' };
      }

      const { sharePayload, userId, user } = extractAuthContext(payload);
      if (!docId) throw { code: 4403, reason: 'Forbidden: Missing document' };
      if (requestedRevision !== undefined || control) {
        const current = await prisma.document.findUnique({ where: { id: docId }, select: { contentAst: true } });
        if (((current?.contentAst as any)?._syncnoteResetId || 'initial') !== (requestedRevision || 'initial')) {
          throw { code: 4409, reason: 'DOCUMENT_RESTORED' };
        }
      }
      const permission = await checkDocAccess(docId, userId, sharePayload);

      if (permission === DocPermission.NONE) {
        throw { code: 4403, reason: 'Forbidden: No permission to access document' };
      }

      data.context.user = user;
      data.context.permission = permission || DocPermission.READ;
      data.context.sharePayload = sharePayload;
      data.context.sessionPayload = sharePayload ? undefined : payload;
      if (control) data.connection.readOnly = await control.isReadOnly(docId, userId, permission);

      if (data.context.permission === DocPermission.READ) {
        data.connection.readOnly = true;
      }

      return {
        user: data.context.user,
        permission: data.context.permission,
      };
    },
    async beforeHandleMessage(data) {
      if (control && !await control.refreshConnection(data.documentName, data.connection)) {
        throw { code: 4403, reason: 'Document access revoked' };
      }
      const sharePayload = data.context.sharePayload;
      const sessionPayload = data.context.sessionPayload;
      if (sessionPayload && !await isSessionActive(sessionPayload)) {
        throw { code: 4403, reason: 'Forbidden: Session revoked or expired' };
      }
      if (sharePayload && await checkDocAccess(data.documentName, undefined, sharePayload) === DocPermission.NONE) {
        throw { code: 4403, reason: 'Forbidden: Share link revoked or expired' };
      }
    },
    async onLoadDocument(data) {
      const loaded = await store.loadDocument(data.documentName);
      store.bindDocument?.(data.document, loaded);
      savedVectors.set(data.documentName, Array.from(Y.encodeStateVector(loaded)));
      return loaded;
    },
    async connected(data) {
      const stateVector = savedVectors.get(data.documentName);
      if (stateVector) data.connectionInstance.sendStateless(JSON.stringify({ type: 'DOCUMENT_SAVED', stateVector }));
    },
    async beforeUnloadDocument(data) { savedVectors.delete(data.documentName); },
    async onStoreDocument(data) {
      if (data.instance && data.instance.documents.get(data.documentName) !== data.document) return;
      const stateVector = Array.from(Y.encodeStateVector(data.document));
      try {
        await store.saveDocument(data.documentName, data.document);
      } catch (error) {
        data.document.broadcastStateless(JSON.stringify({ type: 'DOCUMENT_SAVE_FAILED' }));
        throw error;
      }
      if (data.instance && data.instance.documents.get(data.documentName) !== data.document) return;
      savedVectors.set(data.documentName, stateVector);
      data.document.broadcastStateless(JSON.stringify({ type: 'DOCUMENT_SAVE_RECOVERED' }));
      data.document.broadcastStateless(JSON.stringify({ type: 'DOCUMENT_SAVED', stateVector }));
    },
  });
  const unload = instance.unloadDocument.bind(instance);
  instance.unloadDocument = async (document) => {
    if (instance.documents.get(document.name) !== document) { document.destroy(); return; }
    await unload(document);
  };
  return instance;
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
  server.listen().then(() => {
    console.log(`SyncNote Collab Server listening on port ${port}`);
  });
}
