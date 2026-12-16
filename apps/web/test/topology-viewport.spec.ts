import { describe, expect, it } from 'vitest';
import {
  constrainGraphView,
  FIT_GRAPH_VIEW,
  fitTopologyBounds,
  graphCenter,
  layoutGraphLabel,
  MAX_GRAPH_ZOOM,
  MIN_GRAPH_ZOOM,
  wheelZoomMultiplier,
  zoomGraphAt,
  type GraphBox,
  type GraphPoint,
  type GraphView,
} from '../src/components/Topology/topologyViewport';
import type { TopologyGraph } from '../src/components/Topology/topologyGraph';

const frame = { x: 54, y: 100, width: 845, height: 520 };
function project(world: GraphPoint, view: GraphView, box: GraphBox) {
  const center = graphCenter(box);
  return {
    x: center.x + view.x + (world.x - center.x) * view.zoom,
    y: center.y + view.y + (world.y - center.y) * view.zoom,
  };
}

describe('topology viewport', () => {
  it('keeps the pointed content in place across multiple off-center wheel notches', () => {
    const world = { x: 721, y: 270 };
    const initial = { x: 77, y: -39, zoom: 1.4 };
    const anchor = project(world, initial, frame);
    const after = zoomGraphAt(initial, 1.86, frame, anchor);
    expect(after.zoom).toBeCloseTo(1.86);
    expect(project(world, after, frame).x).toBeCloseTo(anchor.x);
    expect(project(world, after, frame).y).toBeCloseTo(anchor.y);
  });

  it('anchors a moving two-finger midpoint and respects zoom/pan bounds', () => {
    const world = { x: 720, y: 270 };
    const wherever = { x: 628, y: 190 };
    const pinched = zoomGraphAt(FIT_GRAPH_VIEW, 1.9, frame, world, wherever);
    expect(project(world, pinched, frame)).toEqual(wherever);
    expect(zoomGraphAt(pinched, 10, frame, wherever).zoom).toBe(MAX_GRAPH_ZOOM);
    expect(zoomGraphAt(pinched, 0.0001, frame, wherever).zoom).toBe(MIN_GRAPH_ZOOM);
    expect(constrainGraphView({ zoom: 1, x: 20_000, y: -20_000 }, frame)).toEqual({
      zoom: 1,
      x: frame.width - 48,
      y: -frame.height + 48,
    });
    expect(wheelZoomMultiplier(-430, 0, 400, false)).toBeGreaterThan(1);
    expect(wheelZoomMultiplier(2, 1, 400, false)).toBeLessThan(1);
    expect(wheelZoomMultiplier(-30, 0, 400, true)).toBeGreaterThan(wheelZoomMultiplier(-30, 0, 400, false));
  });

  it('uses punctuation boundaries for actual Chinese graph titles without dropping their final characters', () => {
    const cases = [
      { title: '合成专用｜权限演示内部记录', font: 13, expected: ['合成专用｜', '权限演示内部记录'] },
      { title: '星桥校园服务平台｜平台运维组', font: 14, expected: ['星桥校园服务平台｜', '平台运维组'] },
      { title: '值班自助：报到预约遇到权限提示', font: 13, expected: ['值班自助：', '报到预约遇到权限提示'] },
    ];
    for (const { title, font, expected } of cases) {
      const layout = layoutGraphLabel(title, font);
      expect(layout.lines).toEqual(expected);
      expect(layout.lines.join('')).toBe(title);
      expect(layout.width).toBeLessThanOrEqual(font * 14.5);
    }
  });

  it('balances a title without punctuation rather than stranding its last character', () => {
    const title = '权限核查维护与发布流程检查细则';
    const layout = layoutGraphLabel(title, 13);
    expect(layout.lines.join('')).toBe(title);
    expect(layout.lines.every((line) => Array.from(line).length >= 5)).toBe(true);
    expect(layout.width).toBeLessThanOrEqual(13 * 14.5);
  });

  it('fits wrapped labels at graph edges and allows the full title in the nodes outside the drawing', () => {
    const title = '值班自助：报到预约遇到权限提示';
    const edge = { id: 'edge', kind: 'doc' as const, label: title, x: 1015, y: 649, radius: 18, depth: 2 };
    const small = {
      id: 'root',
      kind: 'workspace' as const,
      label: '团队空间',
      x: 110,
      y: 10,
      radius: 25,
      depth: 0,
    };
    const graph: TopologyGraph = {
      mode: 'hierarchy',
      width: 1040,
      height: 680,
      nodes: [edge, small],
      edges: [],
      stats: { docCount: 1, edgeCount: 0, lockedCount: 0, staleCount: 0, tagHubCount: 0 },
    };
    const label = layoutGraphLabel(title, 13);
    expect(label.lines.length).toBe(2);
    expect(label.lines.join('')).toBe(title);
    const bounds = fitTopologyBounds(
      graph,
      new Map([
        [edge.id, label],
        [small.id, layoutGraphLabel(small.label, 14)],
      ]),
    );
    expect(bounds.x + bounds.width).toBeGreaterThan(edge.x + label.width / 2);
    expect(bounds.y + bounds.height).toBeGreaterThan(edge.y + edge.radius + label.height);
    expect(bounds.x).toBeLessThan(small.x - small.radius);
    expect(bounds.y).toBeLessThan(small.y - small.radius);
    const dense = layoutGraphLabel('很长但不改变完整文档标题'.repeat(30), 13);
    expect(dense.lines).toHaveLength(3);
    expect(dense.lines[2].endsWith('…')).toBe(true);
  });
});
