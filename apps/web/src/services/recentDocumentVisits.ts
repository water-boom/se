const STORAGE_PREFIX = 'noter:recent-document-visits:v1';
const MAX_VISITS = 30;
const MAX_DATE_MILLIS = 8_640_000_000_000_000;

export interface VisitScope {
  userId: string;
  workspaceId: string;
}

export interface DocumentVisit {
  docId: string;
  visitedAt: number;
}

type VisitStorage = Pick<Storage, 'getItem' | 'setItem'>;

function keyFor({ userId, workspaceId }: VisitScope) {
  return `${STORAGE_PREFIX}:${encodeURIComponent(userId)}:${encodeURIComponent(workspaceId)}`;
}

function validDocId(value: unknown): value is string {
  return typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 200;
}

function normalize(value: unknown): DocumentVisit[] {
  if (!Array.isArray(value)) return [];
  const newestById = new Map<string, DocumentVisit>();
  for (const item of value) {
    if (!item || !validDocId(item.docId) || !Number.isSafeInteger(item.visitedAt) || item.visitedAt <= 0 || item.visitedAt > MAX_DATE_MILLIS) continue;
    const prior = newestById.get(item.docId);
    if (!prior || prior.visitedAt <= item.visitedAt) {
      newestById.set(item.docId, { docId: item.docId, visitedAt: item.visitedAt });
    }
  }
  return [...newestById.values()].sort((a, b) => b.visitedAt - a.visitedAt).slice(0, MAX_VISITS);
}

export function readDocumentVisits(scope: VisitScope, storage?: VisitStorage): DocumentVisit[] {
  if (!scope.userId || !scope.workspaceId) return [];
  try {
    const backing = storage ?? globalThis.localStorage;
    const raw = backing.getItem(keyFor(scope));
    return raw && raw.length <= 32_000 ? normalize(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

/** Call only after the active editor reports a successful, authorized open. */
export function rememberDocumentVisit(scope: VisitScope, docId: string, visitedAt = Date.now(), storage?: VisitStorage) {
  if (!scope.userId || !scope.workspaceId || !validDocId(docId) || !Number.isSafeInteger(visitedAt) || visitedAt <= 0 || visitedAt > MAX_DATE_MILLIS) return;
  try {
    const backing = storage ?? globalThis.localStorage;
    const previous = readDocumentVisits(scope, backing).filter((entry) => entry.docId !== docId);
    const visits = normalize([{ docId, visitedAt }, ...previous]);
    backing.setItem(keyFor(scope), JSON.stringify(visits));
  } catch {
    // Local storage restrictions must never prevent a document from opening.
  }
}

/** Stored IDs are not authority, and no cached titles are shown. */
export function projectDocumentVisits<T extends { id: string; workspaceId: string }>(
  visits: readonly DocumentVisit[],
  currentVisibleDocs: readonly T[],
  workspaceId: string,
) {
  const visible = new Map(currentVisibleDocs.filter((doc) => doc.workspaceId === workspaceId).map((doc) => [doc.id, doc]));
  return visits.flatMap((visit) => {
    const doc = visible.get(visit.docId);
    return doc ? [{ doc, visitedAt: visit.visitedAt }] : [];
  });
}
