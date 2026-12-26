import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { DocPermission } from '@syncnote/shared';
import { persistenceManager } from '../src/persistence.js';
import {
  createCollabServer,
  createJwtToken,
  setCustomPermissionChecker,
  setCustomSessionChecker,
  setPrismaClient,
} from '../src/index.js';

describe('Task-14: Yjs CRDT State Sync & Awareness Broadcasting (crdt.spec.ts)', () => {
  const TEST_PORT = 12345;
  let testServer: any;
  const token = createJwtToken({ sub: 'user-crdt' });

  beforeAll(async () => {
    setCustomSessionChecker(async () => true);
    setCustomPermissionChecker(async () => DocPermission.EDIT);
    // This suite exercises provider traffic against a pre-existing empty room.
    persistenceManager.setRedisClient(null);
    const emptyState = Buffer.from(Y.encodeStateAsUpdate(new Y.Doc()));
    setPrismaClient({
      $transaction: async (cb: any) =>
        cb({
          $queryRaw: async () => [{ is_deleted: false, collab_revision: 'initial', yjs_state: emptyState }],
          document: {
            update: async () => {},
          },
        }),
      document: {
        findUnique: async () => ({
          contentAst: { type: 'doc', content: [] },
          contentMd: '',
          isDeleted: false,
          collabState: { collabRevision: 'initial', yjsState: emptyState },
        }),
      },
    });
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

  it('should establish SyncStep1/SyncStep2 sync and merge concurrent edits without losing characters', async () => {
    const docName = 'doc-crdt-concurrent';
    const ydocA = new Y.Doc();
    const ydocB = new Y.Doc();

    const providerA = new HocuspocusProvider({
      url: `ws://127.0.0.1:${TEST_PORT}`,
      name: docName,
      token,
      document: ydocA,
      WebSocketPolyfill: WebSocket,
    } as any);

    const providerB = new HocuspocusProvider({
      url: `ws://127.0.0.1:${TEST_PORT}`,
      name: docName,
      token,
      document: ydocB,
      WebSocketPolyfill: WebSocket,
    } as any);

    // Wait for both providers to sync
    await Promise.all([
      new Promise<void>((resolve) => providerA.on('synced', () => resolve())),
      new Promise<void>((resolve) => providerB.on('synced', () => resolve())),
    ]);

    // Initial state: A writes "Hello "
    const textA = ydocA.getText('content');
    const textB = ydocB.getText('content');

    textA.insert(0, 'Hello ');

    // Wait for B to receive initial text
    await new Promise<void>((resolve) => {
      const observer = () => {
        if (textB.toString() === 'Hello ') {
          textB.unobserve(observer);
          resolve();
        }
      };
      textB.observe(observer);
    });

    // Concurrent edits: A appends "World!", B inserts "Beautiful " before "World!"
    // Simultaneous transactions
    textA.insert(6, 'World!');
    textB.insert(6, 'Beautiful ');

    // Wait for both to converge
    await new Promise<void>((resolve) => {
      const checkConvergence = () => {
        if (
          textA.toString() === textB.toString() &&
          textA.toString().includes('Hello ') &&
          textA.toString().includes('Beautiful ') &&
          textA.toString().includes('World!')
        ) {
          textA.unobserve(checkConvergence);
          textB.unobserve(checkConvergence);
          resolve();
        }
      };
      textA.observe(checkConvergence);
      textB.observe(checkConvergence);
      checkConvergence();
    });

    expect(textA.toString()).toBe(textB.toString());
    expect(textA.toString().length).toBe('Hello Beautiful World!'.length);

    providerA.destroy();
    providerB.destroy();
  });

  it('should broadcast awareness cursor, selection, and user avatar', async () => {
    const docName = 'doc-crdt-awareness';
    const ydocA = new Y.Doc();
    const ydocB = new Y.Doc();

    const providerA = new HocuspocusProvider({
      url: `ws://127.0.0.1:${TEST_PORT}`,
      name: docName,
      token,
      document: ydocA,
      WebSocketPolyfill: WebSocket,
    } as any);

    const providerB = new HocuspocusProvider({
      url: `ws://127.0.0.1:${TEST_PORT}`,
      name: docName,
      token,
      document: ydocB,
      WebSocketPolyfill: WebSocket,
    } as any);

    await Promise.all([
      new Promise<void>((resolve) => providerA.on('synced', () => resolve())),
      new Promise<void>((resolve) => providerB.on('synced', () => resolve())),
    ]);

    const userAState = {
      user: {
        name: 'Alice',
        color: '#ff5500',
        avatar: 'https://cdn.example.com/avatar-alice.png',
      },
      cursor: { anchor: 10, head: 15 },
    };

    // Client A updates awareness
    providerA.setAwarenessField('user', userAState.user);
    providerA.setAwarenessField('cursor', userAState.cursor);

    // Client B observes awareness update
    const receivedState = await new Promise<any>((resolve) => {
      const awarenessB = providerB.awareness!;
      const check = () => {
        const states = Array.from(awarenessB.getStates().values());
        const alice = states.find((s: any) => s.user?.name === 'Alice');
        if (alice && alice.cursor?.anchor === 10) {
          awarenessB.off('change', check);
          resolve(alice);
        }
      };
      awarenessB.on('change', check);
      check();
    });

    expect(receivedState.user.name).toBe('Alice');
    expect(receivedState.user.color).toBe('#ff5500');
    expect(receivedState.user.avatar).toBe('https://cdn.example.com/avatar-alice.png');
    expect(receivedState.cursor.anchor).toBe(10);
    expect(receivedState.cursor.head).toBe(15);

    // Test automatic cleanup on disconnect
    const clientAId = providerA.awareness!.clientID;

    const cleanupPromise = new Promise<void>((resolve) => {
      const awarenessB = providerB.awareness!;
      const checkRemoved = () => {
        const clientA = awarenessB.getStates().get(clientAId);
        if (!clientA) {
          awarenessB.off('change', checkRemoved);
          resolve();
        }
      };
      awarenessB.on('change', checkRemoved);
    });

    providerA.destroy();
    await cleanupPromise;

    expect(providerB.awareness!.getStates().get(clientAId)).toBeUndefined();
    providerB.destroy();
  });
});
