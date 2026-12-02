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
    expect(document.broadcastStateless).toHaveBeenCalledWith(JSON.stringify({
      type: 'DOCUMENT_SAVED',
      stateVector: Array.from(Y.encodeStateVector(document)),
      snapshot: Array.from(Y.encodeSnapshot(Y.snapshot(document))),
    }));
  });
  it('acknowledges deletions even when the state vector is unchanged', async () => {
    const store = { loadDocument: vi.fn(), saveDocument: vi.fn().mockResolvedValue(undefined) };
    const server = createCollabServer(1234, store);
    const document = Object.assign(new Y.Doc(), { broadcastStateless: vi.fn() });
    document.getText().insert(0, 'draft');
    await server.configuration.onStoreDocument!({ documentName: 'doc-1', document } as any);
    const before = JSON.parse(document.broadcastStateless.mock.lastCall![0]);
    document.getText().delete(0, 5);
    await server.configuration.onStoreDocument!({ documentName: 'doc-1', document } as any);
    const after = JSON.parse(document.broadcastStateless.mock.lastCall![0]);
    expect(after.stateVector).toEqual(before.stateVector);
    expect(after.snapshot).not.toEqual(before.snapshot);
    expect(Y.snapshotContainsUpdate(Y.decodeSnapshot(Uint8Array.from(before.snapshot)), Y.encodeStateAsUpdate(document))).toBe(false);
    expect(Y.snapshotContainsUpdate(Y.decodeSnapshot(Uint8Array.from(after.snapshot)), Y.encodeStateAsUpdate(document))).toBe(true);
    document.destroy();
  });
});
