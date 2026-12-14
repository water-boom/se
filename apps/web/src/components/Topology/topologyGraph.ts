import type { ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { isDocStale } from '../Dashboard/dashboardInsights';

export type TopologyLayoutMode = 'hierarchy' | 'tagCluster';
export type TopologyFilterMode = 'all' | 'locked' | 'stale' | 'restricted';

export interface TopologyNode {
  id: string;
  kind: 'workspace' | 'tag' | 'doc';
  label: string;
  x: number;
  y: number;
  radius: number;
  depth: number;
  color?: string;
  doc?: ExtendedDocNode;
  tag?: TagItem;
  childCount?: number;
}

export interface TopologyEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: 'hierarchy' | 'tag';
  color?: string;
}

export interface TopologyGraph {
  mode: TopologyLayoutMode;
  width: number;
  height: number;
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  stats: {
    docCount: number;
    edgeCount: number;
    lockedCount: number;
    staleCount: number;
    tagHubCount: number;
  };
}

export interface RelatedTagDocItem {
  doc: ExtendedDocNode;
  sharedTags: TagItem[];
  parentTitle: string;
}

const CANVAS_WIDTH = 1040;
const CANVAS_HEIGHT = 680;
const CENTER_X = CANVAS_WIDTH / 2;
const CENTER_Y = CANVAS_HEIGHT / 2;

export function matchesTopologyFilter(
  doc: ExtendedDocNode,
  filterMode: TopologyFilterMode,
  selectedTagId: string,
  query: string,
): boolean {
  if (selectedTagId && !(doc.tags || []).includes(selectedTagId)) {
    return false;
  }
  if (filterMode === 'locked' && !doc.isLocked) return false;
  if (filterMode === 'stale' && (doc.isLocked || !isDocStale(doc.updatedAt))) return false;
  if (filterMode === 'restricted' && !doc.isRestricted) return false;

  const trimmed = query.trim().toLowerCase();
  if (trimmed && !(doc.title || '').toLowerCase().includes(trimmed)) {
    return false;
  }
  return true;
}

function buildHierarchyGraph(
  workspaceName: string,
  rootDocs: ExtendedDocNode[],
  allDocs: ExtendedDocNode[],
  tags: TagItem[],
): TopologyGraph {
  const tagMap = new Map(tags.map((t) => [t.id, t]));
  const nodes: TopologyNode[] = [
    {
      id: 'ws-root',
      kind: 'workspace',
      label: workspaceName || '团队知识库',
      x: CENTER_X,
      y: CENTER_Y,
      radius: 26,
      depth: 0,
      childCount: rootDocs.length,
    },
  ];
  const edges: TopologyEdge[] = [];
  const placedIds = new Set<string>();

  const computeWeight = (node: ExtendedDocNode): number => {
    const children = node.children || [];
    if (children.length === 0) return 1;
    let total = 1;
    for (const child of children) {
      total += computeWeight(child) * 0.72;
    }
    return total;
  };

  const placeSubtree = (
    node: ExtendedDocNode,
    parentId: string,
    depth: number,
    startAngle: number,
    endAngle: number,
    siblingIndex = 0,
    siblingCount = 1,
  ) => {
    if (placedIds.has(node.id)) return;
    placedIds.add(node.id);

    const midAngle = (startAngle + endAngle) / 2;
    const baseRadiusDist = depth === 1 ? 172 : Math.min(325, 172 + (depth - 1) * 96);
    const siblingStagger = siblingCount >= 4 && siblingIndex % 2 === 1 ? 22 : 0;
    const radiusDist = Math.min(334, baseRadiusDist + siblingStagger);
    // Use slight horizontal aspect stretch so the graph fills the 1040x680 canvas naturally
    const x = CENTER_X + Math.cos(midAngle) * radiusDist * 1.18;
    const y = CENTER_Y + Math.sin(midAngle) * radiusDist * 0.9;

    const firstTagId = (node.tags || []).find((tid) => tagMap.has(tid));
    const firstTagColor = firstTagId ? tagMap.get(firstTagId)?.color : undefined;
    const children = node.children || [];

    nodes.push({
      id: node.id,
      kind: 'doc',
      label: node.title || '无标题页面',
      x,
      y,
      radius: (node.isLocked ? 13 : 10) + Math.min(5, children.length),
      depth,
      color: firstTagColor,
      doc: node,
      childCount: children.length,
    });

    edges.push({
      id: `e:${parentId}->${node.id}`,
      sourceId: parentId,
      targetId: node.id,
      kind: 'hierarchy',
    });

    if (children.length === 0) return;

    const weights = children.map(computeWeight);
    const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
    const rawSpan = endAngle - startAngle;
    const usableSpan = depth === 1 ? Math.max(rawSpan * 0.94, 0.44) : Math.min(Math.PI * 0.72, Math.max(rawSpan * 1.32, 0.56));
    let cursor = midAngle - usableSpan / 2;

    children.forEach((child, idx) => {
      const share = (weights[idx] / totalWeight) * usableSpan;
      placeSubtree(child, node.id, depth + 1, cursor, cursor + share, idx, children.length);
      cursor += share;
    });
  };

  if (rootDocs.length > 0) {
    const rootWeights = rootDocs.map(computeWeight);
    const totalWeight = rootWeights.reduce((acc, w) => acc + w, 0) || 1;
    let angleCursor = -Math.PI / 2;
    const fullCircle = Math.PI * 2;
    rootDocs.forEach((root, idx) => {
      const span = (rootWeights[idx] / totalWeight) * fullCircle;
      placeSubtree(root, 'ws-root', 1, angleCursor, angleCursor + span, idx, rootDocs.length);
      angleCursor += span;
    });
  }

  // Fallback for any disconnected docs not present under rootDocs tree
  const unplaced = allDocs.filter((doc) => !placedIds.has(doc.id));
  if (unplaced.length > 0) {
    const step = (Math.PI * 2) / unplaced.length;
    unplaced.forEach((doc, idx) => {
      const angle = idx * step - Math.PI / 2;
      nodes.push({
        id: doc.id,
        kind: 'doc',
        label: doc.title || '无标题页面',
        x: CENTER_X + Math.cos(angle) * 280,
        y: CENTER_Y + Math.sin(angle) * 210,
        radius: doc.isLocked ? 12 : 9,
        depth: 1,
        doc,
        childCount: doc.children?.length || 0,
      });
    });
  }

  return {
    mode: 'hierarchy',
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    nodes,
    edges,
    stats: {
      docCount: allDocs.length,
      edgeCount: edges.length,
      lockedCount: allDocs.filter((d) => d.isLocked).length,
      staleCount: allDocs.filter((d) => !d.isLocked && isDocStale(d.updatedAt)).length,
      tagHubCount: tags.length,
    },
  };
}

function buildTagClusterGraph(
  allDocs: ExtendedDocNode[],
  tags: TagItem[],
): TopologyGraph {
  const nodes: TopologyNode[] = [];
  const edges: TopologyEdge[] = [];
  const docCountByTag = new Map<string, number>();

  for (const doc of allDocs) {
    for (const tid of doc.tags || []) {
      docCountByTag.set(tid, (docCountByTag.get(tid) || 0) + 1);
    }
  }

  const activeTags = tags.filter((tag) => (docCountByTag.get(tag.id) || 0) > 0);
  const tagAngleMap = new Map<string, number>();

  const hasUntagged = allDocs.some((doc) => !doc.tags || doc.tags.length === 0);
  const totalHubs = activeTags.length + (hasUntagged ? 1 : 0);

  activeTags.forEach((tag, idx) => {
    const angle = (idx / Math.max(1, totalHubs)) * Math.PI * 2 - Math.PI / 2;
    const hubDist = activeTags.length <= 1 ? 0 : 156;
    const x = CENTER_X + Math.cos(angle) * hubDist * 1.15;
    const y = CENTER_Y + Math.sin(angle) * hubDist * 0.9;
    tagAngleMap.set(tag.id, angle);
    nodes.push({
      id: `tag:${tag.id}`,
      kind: 'tag',
      label: `# ${tag.name}`,
      x,
      y,
      radius: 17 + Math.min(7, docCountByTag.get(tag.id) || 0),
      depth: 1,
      color: tag.color,
      tag,
      childCount: docCountByTag.get(tag.id) || 0,
    });
  });

  if (hasUntagged) {
    const angle = (activeTags.length / Math.max(1, totalHubs)) * Math.PI * 2 - Math.PI / 2;
    const hubDist = totalHubs <= 1 ? 0 : 156;
    tagAngleMap.set('__untagged__', angle);
    nodes.push({
      id: 'tag:__untagged__',
      kind: 'tag',
      label: '未归类标签',
      x: CENTER_X + Math.cos(angle) * hubDist * 1.15,
      y: CENTER_Y + Math.sin(angle) * hubDist * 0.9,
      radius: 15,
      depth: 1,
      color: '#94a3b8',
      childCount: allDocs.filter((doc) => !doc.tags || doc.tags.length === 0).length,
    });
  }

  // Sort docs by primary tag angle so documents cluster near their tags without overlapping
  const sortedDocs = [...allDocs].sort((a, b) => {
    const angleFor = (doc: ExtendedDocNode): number => {
      const validTags = (doc.tags || []).filter((tid) => tagAngleMap.has(tid));
      if (validTags.length === 0) return tagAngleMap.get('__untagged__') ?? Math.PI;
      let sumCos = 0;
      let sumSin = 0;
      validTags.forEach((tid) => {
        const ang = tagAngleMap.get(tid) || 0;
        sumCos += Math.cos(ang);
        sumSin += Math.sin(ang);
      });
      return Math.atan2(sumSin, sumCos);
    };
    const diff = angleFor(a) - angleFor(b);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });

  const tagMap = new Map(tags.map((t) => [t.id, t]));
  const totalDocs = Math.max(1, sortedDocs.length);
  sortedDocs.forEach((doc, idx) => {
    const angle = (idx / totalDocs) * Math.PI * 2 - Math.PI / 2;
    // Stagger outer radius on 6+ doc graphs for crisp visual separation
    const ringBoost = sortedDocs.length >= 6 && idx % 2 === 1 ? 38 : 0;
    const rx = 305 + ringBoost;
    const ry = 220 + ringBoost * 0.72;
    const x = CENTER_X + Math.cos(angle) * rx;
    const y = CENTER_Y + Math.sin(angle) * ry;

    const validTags = (doc.tags || []).filter((tid) => tagMap.has(tid));
    const primaryTag = validTags[0] ? tagMap.get(validTags[0]) : undefined;

    nodes.push({
      id: doc.id,
      kind: 'doc',
      label: doc.title || '无标题页面',
      x,
      y,
      radius: doc.isLocked ? 12 : 9.5,
      depth: 2,
      color: primaryTag?.color,
      doc,
      childCount: doc.children?.length || 0,
    });

    if (validTags.length === 0) {
      edges.push({
        id: `e:tag:__untagged__->${doc.id}`,
        sourceId: 'tag:__untagged__',
        targetId: doc.id,
        kind: 'tag',
        color: '#94a3b8',
      });
    } else {
      validTags.forEach((tid) => {
        const tag = tagMap.get(tid);
        edges.push({
          id: `e:tag:${tid}->${doc.id}`,
          sourceId: `tag:${tid}`,
          targetId: doc.id,
          kind: 'tag',
          color: tag?.color,
        });
      });
    }
  });

  return {
    mode: 'tagCluster',
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    nodes,
    edges,
    stats: {
      docCount: allDocs.length,
      edgeCount: edges.length,
      lockedCount: allDocs.filter((d) => d.isLocked).length,
      staleCount: allDocs.filter((d) => !d.isLocked && isDocStale(d.updatedAt)).length,
      tagHubCount: activeTags.length,
    },
  };
}

/** 根据模式装配空间知识拓扑图节点与关联边坐标。 */
export function buildTopologyGraph(params: {
  mode: TopologyLayoutMode;
  workspaceName: string;
  rootDocs: ExtendedDocNode[];
  allDocs: ExtendedDocNode[];
  tags: TagItem[];
}): TopologyGraph {
  if (params.mode === 'tagCluster') {
    return buildTagClusterGraph(params.allDocs, params.tags);
  }
  return buildHierarchyGraph(params.workspaceName, params.rootDocs, params.allDocs, params.tags);
}

/** 计算悬停/选中节点的一跳邻接关系集合，用于高亮知识链路与弱化无关节点。 */
export function collectHighlightedGraphSet(
  graph: TopologyGraph,
  activeNodeId: string | null,
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  if (!activeNodeId) return { nodeIds, edgeIds };

  nodeIds.add(activeNodeId);

  const parentEdgeByTarget = new Map<string, TopologyEdge>();
  for (const edge of graph.edges) {
    if (edge.kind === 'hierarchy') {
      parentEdgeByTarget.set(edge.targetId, edge);
    }
    if (edge.sourceId === activeNodeId || edge.targetId === activeNodeId) {
      edgeIds.add(edge.id);
      nodeIds.add(edge.sourceId);
      nodeIds.add(edge.targetId);
    }
  }

  // Trace ancestors up to ws-root in hierarchy mode so readers see full branch lineage
  let cursor: string | undefined = activeNodeId;
  const guard = new Set<string>();
  while (cursor && !guard.has(cursor)) {
    guard.add(cursor);
    const parentEdge = parentEdgeByTarget.get(cursor);
    if (!parentEdge) break;
    edgeIds.add(parentEdge.id);
    nodeIds.add(parentEdge.sourceId);
    cursor = parentEdge.sourceId;
  }

  return { nodeIds, edgeIds };
}

/** 查找与当前文档共享知识标签的跨目录关联推荐文档。 */
export function findRelatedDocsByTags(
  currentDocId: string,
  allDocs: ExtendedDocNode[],
  tags: TagItem[],
  limit = 4,
): RelatedTagDocItem[] {
  const docMap = new Map(allDocs.map((d) => [d.id, d]));
  const current = docMap.get(currentDocId);
  if (!current || !current.tags || current.tags.length === 0) return [];

  const currentTagSet = new Set(current.tags);
  const tagMap = new Map(tags.map((t) => [t.id, t]));

  const scored: Array<{ doc: ExtendedDocNode; sharedTags: TagItem[]; parentTitle: string }> = [];
  for (const candidate of allDocs) {
    if (candidate.id === currentDocId) continue;
    const overlap = (candidate.tags || [])
      .filter((tid) => currentTagSet.has(tid))
      .map((tid) => tagMap.get(tid))
      .filter((t): t is TagItem => Boolean(t));
    if (overlap.length === 0) continue;

    const parent = candidate.parentId ? docMap.get(candidate.parentId) : undefined;
    scored.push({
      doc: candidate,
      sharedTags: overlap,
      parentTitle: parent?.title || '空间根目录',
    });
  }

  scored.sort((a, b) => {
    if (b.sharedTags.length !== a.sharedTags.length) {
      return b.sharedTags.length - a.sharedTags.length;
    }
    if (a.doc.isLocked !== b.doc.isLocked) {
      return a.doc.isLocked ? -1 : 1;
    }
    return new Date(b.doc.updatedAt).getTime() - new Date(a.doc.updatedAt).getTime();
  });

  return scored.slice(0, limit);
}
