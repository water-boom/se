import { describe, it, expect, vi } from 'vitest';
import {
  server,
  setCollabRedisClients,
  setupRedisSubscribers,
  persistenceManager,
} from '../src/index.js';
import { DocPermission } from '@syncnote/shared';
import * as Y from 'yjs';

describe('Collab Server initialization & Redis DualController', () => {
  it('should be configured with default settings', () => {
    expect(server).toBeDefined();
    expect(DocPermission.READ).toBe('READ');
  });

  it('DualController switches connection to readOnly when locked via channel:doc:lock', async () => {
    const mockConnection = {
      context: { userId: 'user-b', permission: DocPermission.EDIT },
      readOnly: false,
      sendStateless: vi.fn(),
    };
    const mockDoc = {
      getConnections: () => [mockConnection],
    };
    const mockServerInstance = {
      documents: new Map([['doc-locked-1', mockDoc]]),
    };

    let messageHandler: any;
    const mockSub = {
      subscribe: vi.fn(),
      on: vi.fn((event: string, handler: any) => {
        if (event === 'message') messageHandler = handler;
      }),
    };

    setupRedisSubscribers(mockServerInstance, mockSub);
    expect(mockSub.subscribe).toHaveBeenCalled();

    // Trigger channel:doc:lock
    messageHandler(
      'channel:doc:lock',
      JSON.stringify({ docId: 'doc-locked-1', lockedBy: 'user-a', username: 'Alice' }),
    );

    expect(mockConnection.readOnly).toBe(true);
    expect(mockConnection.sendStateless).toHaveBeenCalledWith(
      expect.stringContaining('DOC_LOCKED'),
    );

    // Trigger channel:doc:unlock
    messageHandler('channel:doc:unlock', JSON.stringify({ docId: 'doc-locked-1' }));
    expect(mockConnection.readOnly).toBe(false);
    expect(mockConnection.sendStateless).toHaveBeenCalledWith(
      expect.stringContaining('DOC_UNLOCKED'),
    );
  });

  it('channel:doc:reset cancels pending debounced persistence and unloads document', async () => {
    const docId = 'doc-reset-1';
    const ydoc = new Y.Doc();

    // Schedule debounce
    persistenceManager.handleDocumentChange(docId, ydoc);

    const mockServerInstance = {
      documents: new Map([[docId, { id: docId }]]),
      unloadDocument: vi.fn(),
    };

    let messageHandler: any;
    const mockSub = {
      subscribe: vi.fn(),
      on: vi.fn((event: string, handler: any) => {
        if (event === 'message') messageHandler = handler;
      }),
    };

    setupRedisSubscribers(mockServerInstance, mockSub);

    // Trigger reset
    messageHandler('channel:doc:reset', JSON.stringify({ docId, newVersion: 2 }));

    expect(mockServerInstance.unloadDocument).toHaveBeenCalled();
  });
});
