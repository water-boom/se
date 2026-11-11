import { Server, Hocuspocus } from '@hocuspocus/server';
import { DocPermission } from '@syncnote/shared';
import dotenv from 'dotenv';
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
  store: Pick<PersistenceManager, 'loadDocument' | 'saveDocument'> = persistenceManager,
) {
  let shareValidationTimer: ReturnType<typeof setInterval> | undefined;
  let checkingShares = false;
  return Server.configure({
    port: customPort ?? port,
    timeout: 30000,
    debounce: 2000,
    async onListen(data) {
      shareValidationTimer = setInterval(() => {
        if (checkingShares) return;
        checkingShares = true;
        void validateActiveShareConnections(data.instance)
          .catch((error) => console.error('Failed to check active share connections:', error))
          .finally(() => { checkingShares = false; });
      }, 5000);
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
      const token = data.token || data.requestParameters.get('token');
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
      const permission = await checkDocAccess(docId, userId, sharePayload);

      if (permission === DocPermission.NONE) {
        throw { code: 4403, reason: 'Forbidden: No permission to access document' };
      }

      data.context.user = user;
      data.context.permission = permission || DocPermission.READ;
      data.context.sharePayload = sharePayload;
      data.context.sessionPayload = sharePayload ? undefined : payload;

      if (data.context.permission === DocPermission.READ) {
        data.connection.readOnly = true;
      }

      return {
        user: data.context.user,
        permission: data.context.permission,
      };
    },
    async beforeHandleMessage(data) {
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
      return store.loadDocument(data.documentName);
    },
    async onStoreDocument(data) {
      try {
        await store.saveDocument(data.documentName, data.document);
      } catch (error) {
        data.document.broadcastStateless(JSON.stringify({ type: 'DOCUMENT_SAVE_FAILED' }));
        throw error;
      }
      data.document.broadcastStateless(JSON.stringify({ type: 'DOCUMENT_SAVE_RECOVERED' }));
    },
  });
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
