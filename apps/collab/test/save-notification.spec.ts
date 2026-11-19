import { describe, expect, it, vi } from 'vitest';
import { createCollabServer } from '../src/index.js';
import * as Y from 'yjs';

describe('Document persistence notifications', () => {
  it('notifies connected clients and propagates a database save failure', async () => {
    const store = { loadDocument: vi.fn(), saveDocument: vi.fn().mockRejectedValue(new Error('database unavailable')) };
    const server = createCollabServer(1234, store as any);
    const document = Object.assign(new Y.Doc(), { broadcastStateless: vi.fn() });
    await expect(server.configuration.onStoreDocument!({ documentName: 'doc-1', document } as any))
      .rejects.toThrow('database unavailable');
    expect(document.broadcastStateless).toHaveBeenCalledWith(JSON.stringify({ type: 'DOCUMENT_SAVE_FAILED' }));
  });

  it('clears the warning after a later successful save', async () => {
    const store = { loadDocument: vi.fn(), saveDocument: vi.fn().mockResolvedValue(undefined) };
    const server = createCollabServer(1234, store as any);
    const document = Object.assign(new Y.Doc(), { broadcastStateless: vi.fn() });
    await server.configuration.onStoreDocument!({ documentName: 'doc-1', document } as any);
    expect(document.broadcastStateless).toHaveBeenCalledWith(JSON.stringify({ type: 'DOCUMENT_SAVE_RECOVERED' }));
    expect(document.broadcastStateless).toHaveBeenCalledWith(JSON.stringify({ type: 'DOCUMENT_SAVED', stateVector: Array.from(Y.encodeStateVector(document)) }));
  });
});
