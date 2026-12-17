import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { setPrismaClient } from '../src/auth.js';
import { PersistenceManager } from '../src/persistence.js';
import { proseMirrorAstToYDoc, yDocToProseMirrorAstAndMd } from '../src/serializer.js';

// The first user reads the page, then reopens it with a cached copy. Two identical
// paragraphs are intentional: comparing or deduplicating by text would lose data.
const ast = {
  type: 'doc',
  content: Array.from({ length: 8 }, (_, i) => ({
    type: 'paragraph',
    content: [{ type: 'text', text: i < 2 ? '同文' : '第' + i + '条' }],
  })),
};

function fixture() {
  const row = {
    contentAst: ast as Record<string, unknown>,
    contentMd: 'unchanged',
    isDeleted: false,
    isLocked: false,
    collabState: { collabRevision: 'r1', yjsState: null } as
      { collabRevision: string; yjsState: Buffer | null } | null,
  };
  const read = async () => structuredClone(row);
  const lock = vi.fn(async () => [{ id: 'd' }]);
  const seed = vi.fn(async (_sql: TemplateStringsArray, id: string, bytes: Buffer, revision: string) => {
    if (id !== 'd' || row.isLocked || row.isDeleted ||
        row.collabState?.yjsState || (row.collabState && row.collabState.collabRevision !== revision)) return 0;
    row.collabState = { yjsState: Buffer.from(bytes), collabRevision: revision };
    return 1;
  });
  const update = vi.fn();
  const publish = vi.fn();
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray) => {
      if (sql.join('').includes('LEFT JOIN')) {
        return [{
          is_deleted: row.isDeleted, is_locked: row.isLocked,
          collab_revision: row.collabState?.collabRevision ?? null,
          yjs_state: row.collabState?.yjsState,
        }];
      }
      expect(sql.join('')).toContain('FOR UPDATE');
      return lock();
    },
    $executeRaw: seed,
    document: { findUnique: read, update },
    documentCollabState: {
      upsert: vi.fn(async ({ create, update: data }) => {
        row.collabState = { ...(row.collabState ?? create), ...data };
      }),
    },
  };
  // Parallel openings may both see a NULL outer read; only the locked reload
  // observes the other transaction's successful seed.
  let queue = Promise.resolve();
  setPrismaClient({
    document: { findUnique: read },
    $transaction(work: (db: typeof tx) => Promise<unknown>) {
      const result = queue.then(() => work(tx));
      queue = result.then(() => undefined, () => undefined);
      return result;
    },
  });
  const open = () => {
    const manager = new PersistenceManager();
    manager.setRedisClient({ status: 'ready', publish, disconnect() {} });
    return manager;
  };
  return { row, lock, seed, update, publish, open };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('Collab AST-only room continuity', () => {
  it('reuses one Yjs identity across replicas, refreshes and real offline edits', async () => {
    const { open, row, seed, publish, update } = fixture();
    const a = open(), b = open();
    const [first, second] = await Promise.all([a.loadDocument('d'), b.loadDocument('d')]);
    const cached = Y.encodeStateAsUpdate(first);
    Y.applyUpdate(second, cached);
    expect(yDocToProseMirrorAstAndMd(second).ast).toEqual(ast);
    expect(seed).toHaveBeenCalledOnce();
    expect(row.collabState?.collabRevision).toBe('r1');
    expect(row.collabState?.yjsState).toEqual(Buffer.from(cached));
    await b.flushNow('d', second);
    expect(update).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();

    const offline = new Y.Doc();
    Y.applyUpdate(offline, cached);
    const paragraph = offline.getXmlFragment('default').get(0) as Y.XmlElement;
    (paragraph.get(0) as Y.XmlText).insert(0, '补充：');
    const reopened = await b.loadDocument('d');
    Y.applyUpdate(reopened, Y.encodeStateAsUpdate(offline));
    expect(yDocToProseMirrorAstAndMd(reopened).md.split('补充：')).toHaveLength(2);
    expect(yDocToProseMirrorAstAndMd(reopened).ast.content).toHaveLength(8);
    await b.saveDocument('d', reopened);
    expect(update).toHaveBeenCalledOnce();
    expect(publish).toHaveBeenCalledOnce();
    expect(seed).toHaveBeenCalledOnce();
  });

  it.each(['initial', 'reset-old'])('preserves the advertised %s revision on missing state rows', async (revision) => {
    const { open, row } = fixture();
    row.collabState = null;
    if (revision !== 'initial') row.contentAst = { ...ast, _syncnoteResetId: revision };
    const room = await open().loadDocument('d');
    expect(row.collabState).toEqual({ collabRevision: revision, yjsState: Buffer.from(Y.encodeStateAsUpdate(room)) });
    expect(yDocToProseMirrorAstAndMd(room).ast).toEqual(ast);
  });

  it('prefers an authoritative update that arrived during the row lock', async () => {
    const { open, lock, row, seed } = fixture();
    const authority = proseMirrorAstToYDoc({ type: 'doc', content: [ast.content[0]] });
    lock.mockImplementationOnce(async () => {
      row.collabState!.yjsState = Buffer.from(Y.encodeStateAsUpdate(authority));
      return [{ id: 'd' }];
    });
    const current = await open().loadDocument('d');
    expect(Y.encodeStateAsUpdate(current)).toEqual(Y.encodeStateAsUpdate(authority));
    expect(seed).not.toHaveBeenCalled();
  });

  it('rejects restoration, deletion and failed initialization rather than serving a conflicting seed', async () => {
    const { open, lock, row, seed } = fixture();
    lock.mockImplementationOnce(async () => {
      row.collabState!.collabRevision = 'r2';
      return [{ id: 'd' }];
    });
    await expect(open().loadDocument('d')).rejects.toThrow(/revision/i);
    lock.mockImplementationOnce(async () => {
      row.isDeleted = true;
      return [{ id: 'd' }];
    });
    await expect(open().loadDocument('d')).rejects.toThrow(/deleted/i);
    expect(seed).not.toHaveBeenCalled();
    row.isDeleted = false;
    seed.mockResolvedValueOnce(0);
    await expect(open().loadDocument('d')).rejects.toThrow();
    seed.mockRejectedValueOnce(new Error('db offline'));
    await expect(open().loadDocument('d')).rejects.toThrow('db offline');
  });

  it('keeps locked reads write-free, accepting actual edits after an in-place unlock', async () => {
    const { open, row, seed, update } = fixture();
    row.isLocked = true;
    const manager = open();
    const loaded = await manager.loadDocument('d');
    const room = new Y.Doc();
    manager.bindDocument(room, loaded);
    Y.applyUpdate(room, Y.encodeStateAsUpdate(loaded));
    await manager.flushNow('d', room);
    expect(seed).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    row.isLocked = false;
    const block = room.getXmlFragment('default').get(0) as Y.XmlElement;
    (block.get(0) as Y.XmlText).insert(0, '修订：');
    manager.recordAcceptedState(room);
    await manager.saveDocument('d', room);
    expect(update).toHaveBeenCalledOnce();
    const reopened = await open().loadDocument('d');
    Y.applyUpdate(reopened, Y.encodeStateAsUpdate(room));
    expect(yDocToProseMirrorAstAndMd(reopened).ast.content).toHaveLength(8);
    expect(yDocToProseMirrorAstAndMd(reopened).md).toMatch(/^修订：同文/);
  });

  it('does not re-seed legacy inline Yjs data or fall back from corrupt binary content', async () => {
    const { open, row, seed } = fixture();
    const stored = new Y.Doc();
    stored.getText('content').insert(0, '旧版');
    const bytes = Buffer.from(Y.encodeStateAsUpdate(stored));
    row.contentAst = { ...ast, _syncnoteYjsState: bytes.toString('base64') };
    const room = await open().loadDocument('d');
    expect(Buffer.from(Y.encodeStateAsUpdate(room))).toEqual(bytes);
    row.collabState!.yjsState = Buffer.alloc(0);
    await expect(open().loadDocument('d')).rejects.toThrow(/Invalid stored Yjs state/);
    expect(seed).not.toHaveBeenCalled();
  });

  it('prevents a stale frozen room from replacing an independently initialized document', async () => {
    const { open, row, update, publish } = fixture();
    row.isLocked = true;
    const old = open();
    const cached = await old.loadDocument('d');
    row.isLocked = false;
    const authoritative = await open().loadDocument('d');
    cached.getXmlFragment('default').delete(0, 1);
    old.recordAcceptedState(cached);
    await expect(old.saveDocument('d', cached)).rejects.toThrow(/reload required/);
    expect(update).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(row.collabState?.yjsState).toEqual(Buffer.from(Y.encodeStateAsUpdate(authoritative)));
  });

  it('honors a lock obtained while waiting and leaves the frozen row untouched', async () => {
    const { open, row, lock, seed, update, publish } = fixture();
    lock.mockImplementationOnce(async () => {
      row.isLocked = true;
      return [{ id: 'd' }];
    });
    const owner = open();
    const loaded = await owner.loadDocument('d');
    expect(yDocToProseMirrorAstAndMd(loaded).ast).toEqual(ast);
    row.isLocked = false;
    await owner.flushNow('d', loaded);
    expect(seed).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('derives an identical seed across locked replicas so cross-instance sync does not duplicate blocks', async () => {
    const { open, row, seed, update } = fixture();
    row.isLocked = true;
    const replicaA = open();
    const replicaB = open();
    const [docA, docB] = await Promise.all([replicaA.loadDocument('d'), replicaB.loadDocument('d')]);
    expect(Buffer.from(Y.encodeStateAsUpdate(docA))).toEqual(Buffer.from(Y.encodeStateAsUpdate(docB)));

    // Simulate @hocuspocus/extension-redis exchanging sync steps between locked rooms.
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB));
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    expect(yDocToProseMirrorAstAndMd(docA).ast).toEqual(ast);
    expect(seed).not.toHaveBeenCalled();

    row.isLocked = false;
    const block = docA.getXmlFragment('default').get(0) as Y.XmlElement;
    (block.get(0) as Y.XmlText).insert(0, '已解锁：');
    replicaA.recordAcceptedState(docA);
    await replicaA.saveDocument('d', docA);
    expect(update).toHaveBeenCalledOnce();
    expect(yDocToProseMirrorAstAndMd(docA).ast.content).toHaveLength(8);
    expect(yDocToProseMirrorAstAndMd(docA).md).toMatch(/^已解锁：同文/);
  });
});
