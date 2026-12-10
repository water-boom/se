import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { DocPermission } from '@syncnote/shared';
import { verifyJwtToken } from '../src/auth.js';
import {
  createCollabServer,
  createJwtToken,
  setCustomPermissionChecker,
  setPrismaClient,
  setCustomSessionChecker,
} from '../src/index.js';

describe('Task-13: Hocuspocus WebSocket Authentication & Handshake (auth.spec.ts)', () => {
  const TEST_PORT = 12344;
  let testServer: any;

  beforeAll(async () => {
    setCustomSessionChecker(async () => true);
    setPrismaClient({ documentShare: { findUnique: async ({ where }: any) =>
      where.shareToken === 'tk_test123' ? {
        docId: 'doc-shared-123', permission: 'READ', allowExport: true,
        expiresAt: null, document: { isDeleted: false },
      } : null,
    } });
    testServer = createCollabServer(TEST_PORT, {
      loadDocument: async () => new Y.Doc(),
      saveDocument: async () => {},
    });
    await testServer.listen();
  });

  afterAll(async () => {
    await testServer.destroy();
    setCustomPermissionChecker(null);
    setCustomSessionChecker(null);
  });

  it('accepts share tokens issued with an independently configured signing key', () => {
    vi.stubEnv('JWT_ACCESS_SECRET', 'workspace-access-test-key-with-at-least-32-characters');
    vi.stubEnv('JWT_SHARE_SECRET', 'workspace-share-test-key-with-at-least-32-characters');
    try {
      expect(verifyJwtToken(createJwtToken({ tokenType: 'share', docId: 'doc-shared-123' })))
        .toMatchObject({ tokenType: 'share', docId: 'doc-shared-123' });
      expect(verifyJwtToken(createJwtToken({ sub: 'user-1' })))
        .toMatchObject({ tokenType: 'access', sub: 'user-1' });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('should reject connection without token with close code 4403', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${TEST_PORT}/doc-auth-1?docId=doc-auth-1`);

    const closeCode = await new Promise<number>((resolve) => {
      ws.on('close', (code) => {
        resolve(code);
      });
      ws.on('error', () => {
        // error event might precede close
      });
    });

    expect(closeCode).toBe(4403);
  });

  it('should reject connection with forged/invalid token with close code 4403', async () => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${TEST_PORT}/doc-auth-2?token=invalid.jwt.token&docId=doc-auth-2`,
    );

    const closeCode = await new Promise<number>((resolve) => {
      ws.on('close', (code) => {
        resolve(code);
      });
      ws.on('error', () => {});
    });

    expect(closeCode).toBe(4403);
  });

  it('should reject connection with expired token with close code 4403', async () => {
    const expiredToken = createJwtToken({
      sub: 'user-expired',
      exp: Math.floor(Date.now() / 1000) - 3600,
    });

    const ws = new WebSocket(
      `ws://127.0.0.1:${TEST_PORT}/doc-auth-3?token=${expiredToken}&docId=doc-auth-3`,
    );

    const closeCode = await new Promise<number>((resolve) => {
      ws.on('close', (code) => {
        resolve(code);
      });
      ws.on('error', () => {});
    });

    expect(closeCode).toBe(4403);
  });

  it('should reject connection when user has no permission (NONE) to document with close code 4403', async () => {
    setCustomPermissionChecker(async (docId, userId) => {
      if (docId === 'doc-restricted' && userId === 'user-unauthorized') {
        return DocPermission.NONE;
      }
      return DocPermission.EDIT;
    });

    const token = createJwtToken({ sub: 'user-unauthorized' });
    const ws = new WebSocket(
      `ws://127.0.0.1:${TEST_PORT}/doc-restricted?token=${token}&docId=doc-restricted`,
    );

    const closeCode = await new Promise<number>((resolve) => {
      ws.on('close', (code) => {
        resolve(code);
      });
      ws.on('error', () => {});
    });

    expect(closeCode).toBe(4403);
  });

  it('should allow connection with valid token and permission, keeping room open', async () => {
    setCustomPermissionChecker(async () => DocPermission.EDIT);

    const token = createJwtToken({ sub: 'user-authorized' });
    const ws = new WebSocket(
      `ws://127.0.0.1:${TEST_PORT}/doc-allowed?token=${token}&docId=doc-allowed`,
    );

    const isOpen = await new Promise<boolean>((resolve) => {
      ws.on('open', () => {
        resolve(true);
      });
      ws.on('close', () => {
        resolve(false);
      });
      ws.on('error', () => {
        resolve(false);
      });
    });

    expect(isOpen).toBe(true);
    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.close();
  });

  it('should allow guest connection carrying valid share token without sub', async () => {
    // No custom permission checker override: exercise checkDocAccess default logic
    setCustomPermissionChecker(null);

    const shareToken = createJwtToken({
      tokenType: 'share',
      docId: 'doc-shared-123',
      shareToken: 'tk_test123',
      permission: 'READ',
      allowExport: true,
    });

    const ws = new WebSocket(
      `ws://127.0.0.1:${TEST_PORT}/doc-shared-123?token=${shareToken}&docId=doc-shared-123`,
    );

    const isOpen = await new Promise<boolean>((resolve) => {
      ws.on('open', () => resolve(true));
      ws.on('close', () => resolve(false));
      ws.on('error', () => resolve(false));
    });

    expect(isOpen).toBe(true);
    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.close();
  });

  it('should reject connection when share token docId does not match requested docId', async () => {
    setCustomPermissionChecker(null);

    const shareToken = createJwtToken({
      tokenType: 'share',
      docId: 'doc-other',
      shareToken: 'tk_test456',
      permission: 'READ',
    });

    const ws = new WebSocket(
      `ws://127.0.0.1:${TEST_PORT}/doc-different?token=${shareToken}&docId=doc-different`,
    );

    const closeCode = await new Promise<number>((resolve) => {
      ws.on('close', (code) => resolve(code));
      ws.on('error', () => {});
    });

    expect(closeCode).toBe(4403);
  });
});
