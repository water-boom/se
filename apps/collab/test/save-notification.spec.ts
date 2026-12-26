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

  it('retries persistence on RETRY_SAVE for authorized writable connections and broadcasts recovery', async () => {
    const { setCustomPermissionChecker, setCustomSessionChecker, setPrismaClient } = await import('../src/auth.js');
    const { DocPermission } = await import('@syncnote/shared');
    setCustomSessionChecker(async () => true);
    setCustomPermissionChecker(async () => DocPermission.EDIT);
    setPrismaClient({
      document: { findUnique: vi.fn().mockResolvedValue({ isLocked: false, isDeleted: false }) },
    });
    try {
      const store = {
        loadDocument: vi.fn(),
        saveDocument: vi.fn().mockResolvedValue(undefined),
        flushNow: vi.fn().mockResolvedValue(undefined),
      };
      const server = createCollabServer(1234, store as any);
      const document = Object.assign(new Y.Doc(), { broadcastStateless: vi.fn() });
      (server as any).documents.set('doc-retry', document);
      const connection = {
        readOnly: false,
        context: { user: { id: 'u1' }, permission: DocPermission.EDIT },
        sendStateless: vi.fn(),
        close: vi.fn(),
      };

      await server.configuration.onStateless!({
        instance: server,
        documentName: 'doc-retry',
        document,
        connection,
        payload: JSON.stringify({ type: 'RETRY_SAVE' }),
      } as any);

      expect(store.flushNow).toHaveBeenCalledTimes(1);
      expect(document.broadcastStateless).toHaveBeenCalledWith(JSON.stringify({ type: 'DOCUMENT_SAVE_RECOVERED' }));

      // Cooldown prevents duplicate burst flushes within 1s
      await server.configuration.onStateless!({
        instance: server,
        documentName: 'doc-retry',
        document,
        connection,
        payload: JSON.stringify({ type: 'RETRY_SAVE' }),
      } as any);
      expect(store.flushNow).toHaveBeenCalledTimes(1);
      document.destroy();
    } finally {
      setCustomPermissionChecker(null);
      setCustomSessionChecker(null);
      setPrismaClient(null);
    }
  });

  it('does not broadcast recovery when RETRY_SAVE flush is skipped or rejected, and ignores readOnly', async () => {
    const { setCustomPermissionChecker, setCustomSessionChecker, setPrismaClient } = await import('../src/auth.js');
    const { DocPermission } = await import('@syncnote/shared');
    setCustomSessionChecker(async () => true);
    setCustomPermissionChecker(async () => DocPermission.EDIT);
    setPrismaClient({
      document: { findUnique: vi.fn().mockResolvedValue({ isLocked: false, isDeleted: false }) },
    });
    try {
      const skippedStore = {
        loadDocument: vi.fn(),
        saveDocument: vi.fn(),
        flushNow: vi.fn().mockResolvedValue(false),
      };
      const serverSkipped = createCollabServer(1234, skippedStore as any);
      const docSkipped = Object.assign(new Y.Doc(), { broadcastStateless: vi.fn() });
      (serverSkipped as any).documents.set('doc-skip', docSkipped);
      const connWritable = {
        readOnly: false,
        context: { user: { id: 'u1' }, permission: DocPermission.EDIT },
        sendStateless: vi.fn(),
        close: vi.fn(),
      };
      await serverSkipped.configuration.onStateless!({
        instance: serverSkipped,
        documentName: 'doc-skip',
        document: docSkipped,
        connection: connWritable,
        payload: JSON.stringify({ type: 'RETRY_SAVE' }),
      } as any);
      expect(skippedStore.flushNow).toHaveBeenCalledTimes(1);
      expect(docSkipped.broadcastStateless).not.toHaveBeenCalled();

      // Read-only connection is ignored
      await serverSkipped.configuration.onStateless!({
        instance: serverSkipped,
        documentName: 'doc-skip',
        document: docSkipped,
        connection: { ...connWritable, readOnly: true },
        payload: JSON.stringify({ type: 'RETRY_SAVE' }),
      } as any);
      expect(skippedStore.flushNow).toHaveBeenCalledTimes(1);

      // Failed flush broadcasts DOCUMENT_SAVE_FAILED
      const failingStore = {
        loadDocument: vi.fn(),
        saveDocument: vi.fn(),
        flushNow: vi.fn().mockRejectedValue(new Error('db down')),
      };
      const serverFail = createCollabServer(1234, failingStore as any);
      const docFail = Object.assign(new Y.Doc(), { broadcastStateless: vi.fn() });
      (serverFail as any).documents.set('doc-fail', docFail);
      await serverFail.configuration.onStateless!({
        instance: serverFail,
        documentName: 'doc-fail',
        document: docFail,
        connection: connWritable,
        payload: JSON.stringify({ type: 'RETRY_SAVE' }),
      } as any);
      expect(docFail.broadcastStateless).toHaveBeenCalledWith(JSON.stringify({ type: 'DOCUMENT_SAVE_FAILED' }));
      expect(docFail.broadcastStateless).not.toHaveBeenCalledWith(JSON.stringify({ type: 'DOCUMENT_SAVE_RECOVERED' }));

      docSkipped.destroy();
      docFail.destroy();
    } finally {
      setCustomPermissionChecker(null);
      setCustomSessionChecker(null);
      setPrismaClient(null);
    }
  });
});

