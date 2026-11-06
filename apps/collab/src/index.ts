import { Server } from '@hocuspocus/server';
import { DocPermission } from '@syncnote/shared';
import dotenv from 'dotenv';
import { Redis } from 'ioredis';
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

let collabRedisClient: Redis | null = null;
let collabRedisSub: Redis | null = null;

export function getCollabRedisClient(): Redis | null {
  if (!collabRedisClient && process.env.NODE_ENV !== 'test') {
    try {
      collabRedisClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      collabRedisClient.on('error', () => {});
    } catch {
      collabRedisClient = null;
    }
  }
  return collabRedisClient;
}

export function setCollabRedisClients(client: any, sub: any) {
  collabRedisClient = client;
  collabRedisSub = sub;
}

export function setupRedisSubscribers(serverInstance: any, subClient?: any) {
  const sub = subClient || collabRedisSub;
  if (!sub) return;

  try {
    sub.subscribe('channel:doc:lock', 'channel:doc:unlock', 'channel:doc:reset', (err: any) => {
      if (err) console.error('Failed to subscribe to redis channels in collab server:', err);
    });

    sub.on('message', async (channel: string, message: string) => {
      try {
        const data = JSON.parse(message);
        const docId = data.docId;
        if (!docId) return;

        if (channel === 'channel:doc:lock') {
          const doc = (serverInstance as any).documents?.get(docId);
          if (doc && typeof doc.getConnections === 'function') {
            doc.getConnections().forEach((conn: any) => {
              if (conn.context?.userId !== data.lockedBy) {
                conn.readOnly = true;
                conn.context.isLocked = true;
                if (typeof conn.sendStateless === 'function') {
                  conn.sendStateless(
                    JSON.stringify({
                      type: 'DOC_LOCKED',
                      docId,
                      lockedBy: data.lockedBy,
                      username: data.username,
                    }),
                  );
                }
              }
            });
          }
        } else if (channel === 'channel:doc:unlock') {
          const doc = (serverInstance as any).documents?.get(docId);
          if (doc && typeof doc.getConnections === 'function') {
            doc.getConnections().forEach((conn: any) => {
              if (conn.context?.permission && conn.context.permission !== DocPermission.READ) {
                conn.readOnly = false;
                conn.context.isLocked = false;
              }
              if (typeof conn.sendStateless === 'function') {
                conn.sendStateless(
                  JSON.stringify({
                    type: 'DOC_UNLOCKED',
                    docId,
                  }),
                );
              }
            });
          }
        } else if (channel === 'channel:doc:reset') {
          // Version rollback happened in REST API!
          // Cancel in-memory debounced save so stale memory state does not overwrite DB
          persistenceManager.cancelPending(docId);
          const doc = (serverInstance as any).documents?.get(docId);
          if (doc && typeof (serverInstance as any).unloadDocument === 'function') {
            (serverInstance as any).unloadDocument(doc);
          }
        }
      } catch (e) {
        console.error('Error handling redis sub message in collab server:', e);
      }
    });
  } catch (err) {
    console.error('Failed to setup redis subscribers:', err);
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
          data.context.userId = userId;
          data.context.user = user;
          data.context.permission = permission;
          if (permission === DocPermission.READ) {
            data.connection.readOnly = true;
          }

          // Redis DualController: Check if document is currently exclusively locked by another user
          const redis = collabRedisClient || getCollabRedisClient();
          if (redis && (redis.status === 'ready' || redis.status === 'connect')) {
            try {
              const lockHolder = await redis.get(`lock:doc:${docId}`);
              if (lockHolder && lockHolder !== userId) {
                data.connection.readOnly = true;
                data.context.isLocked = true;
                data.context.lockHolder = lockHolder;
              }
            } catch {}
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

      data.context.userId = userId;
      data.context.user = user;
      data.context.permission = permission || DocPermission.READ;

      if (data.context.permission === DocPermission.READ) {
        data.connection.readOnly = true;
      }

      if (docId) {
        const redis = collabRedisClient || getCollabRedisClient();
        if (redis && (redis.status === 'ready' || redis.status === 'connect')) {
          try {
            const lockHolder = await redis.get(`lock:doc:${docId}`);
            if (lockHolder && lockHolder !== userId) {
              data.connection.readOnly = true;
              data.context.isLocked = true;
              data.context.lockHolder = lockHolder;
            }
          } catch {}
        }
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
  collabRedisClient,
  collabRedisSub,
};

if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
  server.listen().then(() => {
    console.log(`SyncNote Collab Server listening on port ${port}`);
    try {
      collabRedisSub = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
      setupRedisSubscribers(server, collabRedisSub);
    } catch {}
  });
}
