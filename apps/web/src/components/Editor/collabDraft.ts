import * as Y from 'yjs';

/**
 * A complete Yjs draft can include the initial server tree. Even equal text says nothing about
 * struct identity: replaying that tree against an independently hydrated copy duplicates it.
 * Inspect a detached document first; only compatible updates may reach the live provider.
 */
export function classifyDraft(authority: Y.Doc, stored: Y.Doc, anchor?: Uint8Array): 'covered' | 'compatible' | 'separate' {
  const server = Y.snapshot(authority);
  const update = Y.encodeStateAsUpdate(stored);
  if (Y.snapshotContainsUpdate(server, update)) return 'covered';

  if (anchor) {
    const source = Y.decodeStateVector(anchor);
    if ([...source].every(([client, clock]) => (server.sv.get(client) ?? 0) >= clock)) {
      return 'compatible';
    }
    // Fall through to structural attachment check rather than immediately quarantining,
    // so valid edits attached to current server structs survive an anchor client rotation.
  }

  const storedState = Y.snapshot(stored).sv;
  const overlaps = [...server.sv].some(([client, clock]) => clock > 0 && (storedState.get(client) ?? 0) > 0);
  if (!overlaps) return 'separate';

  // Older caches have no recorded anchor. Accept only body insertions that can be reached
  // from an existing server struct, not a second root tree disconnected from those structs.
  const hasServerItem = (id: Y.ID | null) => id !== null && (server.sv.get(id.client) ?? 0) > id.clock;
  const ids = stored.getXmlFragment('default').toArray()
    .map((block) => block._item)
    .filter((item): item is Y.Item => Boolean(item && !hasServerItem(item.id)));
  const anchored: Y.Item[] = [];
  const attachesToKnown = (id: Y.ID | null) => id !== null && (hasServerItem(id) || anchored.some((item) =>
    item.id.client === id.client && item.id.clock <= id.clock && id.clock < item.id.clock + item.length,
  ));
  while (ids.length > 0) {
    const attachable = ids.findIndex((item) => attachesToKnown(item.origin) || attachesToKnown(item.rightOrigin));
    if (attachable < 0) return 'separate';
    anchored.push(ids.splice(attachable, 1)[0]);
  }
  return 'compatible';
}

/** Read a y-indexeddb v1 cache without creating, rewriting or clearing its original database. */
export function readLegacyDraft(name: string): Promise<Uint8Array | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onupgradeneeded = () => {
      request.transaction?.abort();
      resolve(null);
    };
    request.onblocked = () => reject(new Error('本机草稿暂不可读取'));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('updates')) {
        db.close();
        resolve(null);
        return;
      }
      const rows = db.transaction('updates', 'readonly').objectStore('updates').getAll();
      rows.onerror = () => { db.close(); reject(rows.error); };
      rows.onsuccess = () => {
        db.close();
        try {
          resolve(rows.result.length ? Y.mergeUpdates(rows.result) : null);
        } catch (error) {
          reject(error);
        }
      };
    };
  });
}
