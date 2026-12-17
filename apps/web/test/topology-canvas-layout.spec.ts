import { describe, expect, it } from 'vitest';
import type { ExtendedDocNode, TagItem } from '../src/services/knowledgeBaseStore';
import { buildTopologyGraph, type TopologyGraph } from '../src/components/Topology/topologyGraph';
import {
  fitCanvasNodes, placeCanvasLabels, type CanvasSize,
} from '../src/components/Topology/topologyCanvasLayout';
import type { GraphBox } from '../src/components/Topology/topologyViewport';

const TAGS: TagItem[] = [
  { id: 'ops', name: '上线维护', color: '#b45a36' },
  { id: 'help', name: '流程指引', color: '#248865' },
];

function node(id: string, title: string, parentId: string | null, children: ExtendedDocNode[] = []): ExtendedDocNode {
  return {
    id, title, parentId, children, treePath: '/' + id, workspaceId: 'ws-tests', rank: 'h00000',
    tags: ['ops'], createdAt: '2026-12-01T01:00:00Z', updatedAt: '2026-12-01T01:00:00Z',
    isRestricted: false, isLocked: false, lockedBy: null,
  };
}

function fixture(count = 4, childrenPerBranch = 3) {
  const roots = Array.from({ length: count }, (_, i) => {
    const id = 'guide-' + i;
    return node(id, `活动运营｜分组 ${i + 1} 的值班与应急预案`, null,
      Array.from({ length: childrenPerBranch }, (_, j) =>
        node(id + '-' + j, `工作笔记 ${i + 1}-${j + 1}｜怎样确认交接已经完成`, id),
      ),
    );
  });
  return { workspaceName: '合成团队｜业务与材料共建', rootDocs: roots, allDocs: roots.flatMap((root) => [root, ...(root.children || [])]), tags: TAGS };
}

function overlaps(a: GraphBox, b: GraphBox) {
  return a.x + a.width > b.x && b.x + b.width > a.x &&
    a.y + a.height > b.y && b.y + b.height > a.y;
}

function expectDrawable(graph: TopologyGraph, size: CanvasSize) {
  const fitted = fitCanvasNodes(graph, size);
  expect(fitted.edges).toBe(graph.edges);
  expect(fitted.stats).toBe(graph.stats);
  expect(fitted.nodes.map((item) => item.id)).toEqual(graph.nodes.map((item) => item.id));
  for (const item of fitted.nodes) {
    expect(item.x - item.radius).toBeGreaterThanOrEqual(0);
    expect(item.y - item.radius).toBeGreaterThanOrEqual(0);
    expect(item.x + item.radius).toBeLessThanOrEqual(size.width);
    expect(item.y + item.radius).toBeLessThanOrEqual(size.height);
  }
  const result = placeCanvasLabels(fitted);
  const boxes = [...result.values()].map((item) => item.box);
  for (const [index, box] of boxes.entries()) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height);
    expect(boxes.slice(index + 1).some((other) => overlaps(box, other))).toBe(false);
  }
  return { fitted, result };
}

describe('responsive graph layout on an actual canvas', () => {
  it('fits desktop/mid-size and touch charts without shrinking overview type into unreadable dots', () => {
    for (const [width, height] of [[1034, 687], [720, 496], [372, 348]]) {
      const graph = buildTopologyGraph({ mode: 'hierarchy', ...fixture() });
      const { fitted, result } = expectDrawable(graph, { width, height });
      expect(result.size).toBeGreaterThanOrEqual(width === 372 ? 8 : 13);
      expect([...result.values()].every((label) => label.fontSize >= 12.5)).toBe(true);
      expect(placeCanvasLabels(fitted)).toEqual(result);
      const selected = fitted.nodes.filter((item) => !result.has(item.id));
      if (width === 372) {
        // At least one title that gave its slot to the overview can take it
        // back on selection; titles with no free side remain in the full list.
        expect(selected.some((item) => placeCanvasLabels(fitted, { selectedId: item.id }).has(item.id))).toBe(true);
      }
    }
  });

  it('does not over-scale a single page or hide titles in small touch-friendly diagrams', () => {
    for (const screen of [{ width: 372, height: 320 }, { width: 1030, height: 685 }]) {
      for (const inputs of [fixture(1, 0), fixture(1, 2)]) {
        const graph = buildTopologyGraph({ mode: 'hierarchy', ...inputs });
        const { fitted, result } = expectDrawable(graph, screen);
        expect(fitted.nodes[0]!.radius).toBeLessThanOrEqual(14);
        expect(result.size).toBe(fitted.nodes.length);
        expect([...result.values()].every((label) => label.fontSize >= 12.5 && label.fontSize <= 13.5)).toBe(true);
      }
    }
  });

  it('keeps a deep branch distinct, with actual relationships retained', () => {
    let next: ExtendedDocNode | undefined;
    const allDocs: ExtendedDocNode[] = [];
    for (let i = 10; i > 0; i--) {
      next = node(`deep-${i}`, '分支' + i, i > 1 ? `deep-${i - 1}` : null, next ? [next] : []);
      allDocs.unshift(next);
    }
    const graph = buildTopologyGraph({
      mode: 'hierarchy', workspaceName: '一条长分支', rootDocs: [next!], allDocs, tags: TAGS,
    });
    const { fitted } = expectDrawable(graph, { width: 960, height: 540 });
    expect(new Set(fitted.nodes.map(({ x, y }) => x.toFixed(2) + ',' + y.toFixed(2))).size).toBe(11);
    expect(fitted.edges.map(({ sourceId, targetId }) => [sourceId, targetId])).toContainEqual(['deep-9', 'deep-10']);
  });

  it('keeps real mixed tag links and finite labels on a much larger diagram', () => {
    const inputs = fixture(22, 15);
    inputs.allDocs.forEach((doc, i) => { doc.tags = i % 3 === 0 ? ['ops', 'help'] : i % 3 === 1 ? ['ops'] : []; });
    for (const mode of ['hierarchy', 'tagCluster'] as const) {
      const graph = buildTopologyGraph({ mode, ...inputs });
      const { fitted, result } = expectDrawable(graph, { width: 372, height: 341 });
      expect(graph.stats.docCount).toBe(352);
      expect(result.size).toBeLessThan(fitted.nodes.length);
      if (mode === 'tagCluster') {
        const ids = new Set(graph.nodes.map(({ id }) => id));
        expect(graph.edges.every((edge) => ids.has(edge.sourceId) && ids.has(edge.targetId))).toBe(true);
        expect(graph.edges.filter((edge) => edge.targetId === inputs.allDocs[0]!.id)).toHaveLength(2);
      }
    }
  });
});
