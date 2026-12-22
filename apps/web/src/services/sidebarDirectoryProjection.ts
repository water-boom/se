import type { ExtendedDocNode, TagItem } from './knowledgeBaseStore';
import {
  collectAllDocsFromTree, getAdjacentDocsInTree, getBreadcrumbTrailFromTree,
} from './store/treeHelpers';

export interface VisibleDocumentDirectory {
  roots: ExtendedDocNode[];
  docs: ExtendedDocNode[];
  tags: TagItem[];
}

type LastConfirmedDirectory = { docs: readonly ExtendedDocNode[]; cachedAtCheck?: ReadonlySet<string> };

export function deriveDocumentNavigation(directory: VisibleDocumentDirectory, docId: string) {
  const current = directory.docs.find((doc) => doc.id === docId);
  const parent = current?.parentId ? directory.docs.find((doc) => doc.id === current.parentId) : undefined;
  const visibleIds = new Set(directory.docs.map(({ id }) => id));
  return {
    breadcrumbs: getBreadcrumbTrailFromTree(directory.roots, docId).filter(({ id }) => visibleIds.has(id)),
    adjacent: getAdjacentDocsInTree(directory.roots, docId),
    parent: parent ?? null,
    children: current?.children ?? [],
  };
}

/** Only IDs known before the authoritative request count as removals; a new local row
 * created while that request is in flight was not necessarily part of its snapshot. */
export function updateDirectoryExclusions(
  previous: ReadonlySet<string> | undefined,
  cachedBeforeRequest: readonly string[],
  confirmedIds: ReadonlySet<string>,
): ReadonlySet<string> {
  const excluded = new Set(previous);
  for (const id of cachedBeforeRequest) {
    if (!confirmedIds.has(id)) excluded.add(id);
  }
  for (const id of confirmedIds) excluded.delete(id);
  return excluded;
}

function isStrictDescendantPath(docPath: string, parentPath: string): boolean {
  const normalizedParent = parentPath.endsWith('/') ? parentPath : `${parentPath}/`;
  return docPath.length > normalizedParent.length && docPath.startsWith(normalizedParent);
}

function rebuildVisibleTree(rows: Iterable<ExtendedDocNode>, favoriteIds: ReadonlySet<string>): ExtendedDocNode[] {
  const available = new Map<string, ExtendedDocNode>();
  for (const doc of rows) available.set(doc.id, {
    ...doc, isFavorite: favoriteIds.has(doc.id), children: [],
  });
  const roots: ExtendedDocNode[] = [];
  for (const doc of available.values()) {
    const parent = doc.parentId ? available.get(doc.parentId) : undefined;
    if (
      parent && parent !== doc && typeof doc.treePath === 'string' &&
      typeof parent.treePath === 'string' && parent.treePath &&
      isStrictDescendantPath(doc.treePath, parent.treePath)
    ) {
      parent.children!.push(doc);
    } else {
      // No old metadata is consulted for a missing ancestor.
      roots.push(doc);
    }
  }
  const rankOrder = (a: ExtendedDocNode, b: ExtendedDocNode) => a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0;
  roots.sort(rankOrder);
  for (const node of available.values()) node.children!.sort(rankOrder);
  return roots;
}

/** Reuse one visible set for the ordinary tree, tag matches and the favorites rail. */
export function projectSidebarDirectory({
  tree,
  confirmed,
  cachedAtCheck,
  lastConfirmed,
  locallyRemoved,
  excluded,
  favorites,
  workspaceId,
}: {
  tree: ExtendedDocNode[];
  confirmed?: readonly ExtendedDocNode[];
  cachedAtCheck?: ReadonlySet<string>;
  lastConfirmed?: LastConfirmedDirectory;
  locallyRemoved?: ReadonlySet<string>;
  excluded?: ReadonlySet<string>;
  favorites: readonly ExtendedDocNode[];
  workspaceId?: string;
}) {
  const favoriteIds = new Set(favorites.map(({ id }) => id));
  let roots: ExtendedDocNode[];
  if (confirmed) {
    const local = new Map(collectAllDocsFromTree(tree).map((doc) => [doc.id, doc]));
    const available: ExtendedDocNode[] = [];
    for (const doc of confirmed) {
      if (doc.workspaceId !== workspaceId) continue;
      const live = local.get(doc.id);
      if (!live && cachedAtCheck?.has(doc.id)) continue;
      // Membership always comes from the fresh response. An actual local write can update
      // a row already in that response (rename/move) without another read per interaction.
      const liveMs = live && live.workspaceId === workspaceId ? Date.parse(live.updatedAt) : NaN;
      const hasNewerMetadata = Number.isFinite(liveMs) && liveMs > Date.parse(doc.updatedAt);
      available.push(live && hasNewerMetadata ? live : doc);
    }
    roots = rebuildVisibleTree(available, favoriteIds);
  } else if (excluded?.size) {
    const retain = (items: ExtendedDocNode[]): ExtendedDocNode[] =>
      items.filter((doc) => !excluded.has(doc.id)).map((doc) => ({
        ...doc, children: doc.children ? retain(doc.children) : [],
      }));
    roots = retain(tree);
  } else {
    roots = tree;
  }

  if (!confirmed && lastConfirmed) {
    const local = collectAllDocsFromTree(roots);
    const localIds = new Set(local.map(({ id }) => id));
    // Keep newly granted pages from the last successful read even if the older editor
    // cache has never seen them. Never re-add locally known, removed, or denied rows.
    const added = lastConfirmed.docs.filter((doc) =>
      doc.workspaceId === workspaceId && !localIds.has(doc.id) &&
      !lastConfirmed.cachedAtCheck?.has(doc.id) && !locallyRemoved?.has(doc.id) &&
      !excluded?.has(doc.id),
    );
    if (added.length) roots = rebuildVisibleTree([...local, ...added], favoriteIds);
  }

  const docs = collectAllDocsFromTree(roots);
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const visibleFavorites = favorites.flatMap(({ id }) => {
    const visible = byId.get(id);
    return visible ? [visible] : [];
  });
  return { roots, docs, favorites: visibleFavorites };
}
