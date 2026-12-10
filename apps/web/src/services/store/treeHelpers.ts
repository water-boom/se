import type { ExtendedDocNode, BreadcrumbItem, LockState } from '../knowledgeBaseStore';

export function mapRawDocNodes(nodes: any[]): ExtendedDocNode[] {
  return (nodes || []).map((n: any) => ({
    ...n,
    tags: Array.isArray(n.tags)
      ? n.tags.map((t: any) => (typeof t === 'string' ? t : t.id))
      : [],
    children: n.children ? mapRawDocNodes(n.children) : [],
  }));
}

export function findDocInTree(nodes: ExtendedDocNode[], id: string): ExtendedDocNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.children?.length) {
      const found = findDocInTree(node.children, id);
      if (found) return found;
    }
  }
  return null;
}

export function findDocsByIdsInTree(
  nodes: ExtendedDocNode[],
  ids: Set<string>,
): ExtendedDocNode[] {
  const res: ExtendedDocNode[] = [];
  for (const node of nodes) {
    if (ids.has(node.id)) res.push(node);
    if (node.children?.length) {
      res.push(...findDocsByIdsInTree(node.children, ids));
    }
  }
  return res;
}

export function collectAllDocsFromTree(nodes: ExtendedDocNode[]): ExtendedDocNode[] {
  const result: ExtendedDocNode[] = [];
  const traverse = (list: ExtendedDocNode[]) => {
    for (const node of list) {
      result.push(node);
      if (node.children?.length) traverse(node.children);
    }
  };
  traverse(nodes);
  return result;
}

export function countDescendantsInTree(node: ExtendedDocNode): number {
  return (node.children || []).reduce(
    (sum, child) => sum + 1 + countDescendantsInTree(child),
    0,
  );
}

export function getAdjacentDocsInTree(
  nodes: ExtendedDocNode[],
  docId: string,
): { prev: ExtendedDocNode | null; next: ExtendedDocNode | null } {
  const flat = collectAllDocsFromTree(nodes);
  const idx = flat.findIndex((doc) => doc.id === docId);
  if (idx === -1) return { prev: null, next: null };
  return {
    prev: idx > 0 ? flat[idx - 1] : null,
    next: idx < flat.length - 1 ? flat[idx + 1] : null,
  };
}

export function removeDocFromTree(nodes: ExtendedDocNode[], docId: string): boolean {
  const idx = nodes.findIndex((n) => n.id === docId);
  if (idx !== -1) {
    nodes.splice(idx, 1);
    return true;
  }
  for (const node of nodes) {
    if (node.children && removeDocFromTree(node.children, docId)) {
      return true;
    }
  }
  return false;
}

export function syncLocksToTree(
  nodes: ExtendedDocNode[],
  locks: Record<string, LockState>,
): void {
  nodes.sort((left, right) => (left.rank < right.rank ? -1 : left.rank > right.rank ? 1 : 0));
  for (const node of nodes) {
    const state = locks[node.id];
    if (state) {
      node.isLocked = state.isLocked;
      node.lockedBy = state.lockedBy;
      node.lockedAt = state.lockedAt;
      node.lockReason = state.lockReason;
    }
    if (node.children?.length) {
      syncLocksToTree(node.children, locks);
    }
  }
}

export function getBreadcrumbTrailFromTree(
  nodes: ExtendedDocNode[],
  docId: string,
): BreadcrumbItem[] {
  const current = findDocInTree(nodes, docId);
  if (!current) return [];

  let pathIds: string[] = [];
  if (current.treePath) {
    pathIds = current.treePath.split('/').filter(Boolean);
  }
  if (!pathIds.includes(docId)) {
    const trail: string[] = [docId];
    let currParentId = current.parentId;
    while (currParentId) {
      trail.unshift(currParentId);
      const parentNode = findDocInTree(nodes, currParentId);
      currParentId = parentNode?.parentId || null;
    }
    pathIds = trail;
  }

  return pathIds.map((id) => {
    const node = findDocInTree(nodes, id);
    return {
      id,
      title: node?.title || (id === docId ? current.title : '未知页面'),
      icon: node?.icon || (id === docId ? current.icon : null),
      isCurrent: id === docId,
    };
  });
}
