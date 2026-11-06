import { Server } from '@hocuspocus/server';
import { DocPermission } from '@syncnote/shared';
import dotenv from 'dotenv';
import {
  checkDocAccess,
  createJwtToken,
  prisma,
  setCustomPermissionChecker,
  setPrismaClient,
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

export function createCollabServer(customPort?: number) {
  return Server.configure({
    port: customPort ?? port,
    timeout: 30000,
    debounce: 2000,
    async onListen(data) {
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
              if (!payload) {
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
    async onConnect(data) {
      const token = data.requestParameters.get('token');
      const docId = data.documentName || data.requestParameters.get('docId');

      if (token) {
        const payload = verifyJwtToken(token);
        if (!payload) {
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
      if (!payload) {
        throw { code: 4403, reason: 'Forbidden: Invalid or expired access token' };
      }

      const { sharePayload, userId, user } = extractAuthContext(payload);
      let permission = data.context.permission;
      if (!permission && docId) {
        permission = await checkDocAccess(docId, userId, sharePayload);
      }

      if (permission === DocPermission.NONE) {
        throw { code: 4403, reason: 'Forbidden: No permission to access document' };
      }

      data.context.user = user;
      data.context.permission = permission || DocPermission.READ;

      if (data.context.permission === DocPermission.READ) {
        data.connection.readOnly = true;
      }

      return {
        user: data.context.user,
        permission: data.context.permission,
      };
    },
    async onChange(data) {
      const docId = data.documentName;
      if (docId) {
        persistenceManager.handleDocumentChange(docId, data.document);
      }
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
  verifyJwtToken,
  yDocToProseMirrorAstAndMd,
};

if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
  server.listen().then(() => {
    console.log(`SyncNote Collab Server listening on port ${port}`);
  });
}
