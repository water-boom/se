import type { TopologyGraph, TopologyNode } from './topologyGraph';
import { layoutGraphLabel, type GraphBox, type GraphLabel } from './topologyViewport';

export type CanvasSize = { width: number; height: number };
export interface PlacedGraphLabel extends GraphLabel {
  x: number;
  y: number;
  box: GraphBox;
}

export const DEFAULT_CANVAS_SIZE: CanvasSize = { width: 944, height: 586 };

const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));

/** Fit node coordinates to the actual SVG aspect. Screen-sized labels and node
 * markers are laid out afterwards, so a small canvas does not miniaturize type. */
export function fitCanvasNodes(graph: TopologyGraph, size: CanvasSize): TopologyGraph {
  const { width, height } = size;
  if (!graph.nodes.length) return { ...graph, width, height };
  const compact = width < 540;
  const twoNodes = graph.nodes.length === 2;
  const horizontalPair = twoNodes && width > height * 1.13;
  const aspectStretch = clamp((width / height) ** 0.58, 0.60, 1.54);
  const points = graph.nodes.map((node, index) =>
    twoNodes
      ? { x: horizontalPair ? index * 120 : 0, y: horizontalPair ? 0 : index * 94 }
      : { x: node.x * aspectStretch, y: node.y },
  );
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  // The reserved rim gives edge nodes room for their marks and gives the
  // label placer several sides to choose from rather than clipping titles.
  const insetX = Math.min(width * 0.24, compact ? 27 : 47);
  const insetY = Math.min(height * 0.24, compact ? 32 : 42);
  const largestScale = twoNodes ? (compact ? 1.55 : 2.15) :
    graph.nodes.length >= 9 ? 2.05 : graph.nodes.length >= 5 ? 1.78 : 1.55;
  const fill = Math.min(
    (width - 2 * insetX) / Math.max(1, maxX - minX),
    (height - 2 * insetY) / Math.max(1, maxY - minY),
    largestScale,
  );
  const nodes = graph.nodes.map((node, index) => ({
    ...node,
    x: width / 2 + (points[index]!.x - (minX + maxX) / 2) * fill,
    y: height / 2 + (points[index]!.y - (minY + maxY) / 2) * fill - Math.min(twoNodes ? 11 : 4, height * 0.036),
    radius: node.radius * (compact ? 0.82 : 1),
  }));
  return { ...graph, width, height, nodes };
}

const TILE = 48;
const intersects = (a: GraphBox, b: GraphBox) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

function occupiedCells() {
  const grid = new Map<string, GraphBox[]>();
  const cells = function* ({ x, y, width, height }: GraphBox) {
    for (let i = Math.floor(x / TILE); i <= Math.floor((x + width) / TILE); i++) {
      for (let j = Math.floor(y / TILE); j <= Math.floor((y + height) / TILE); j++) yield `${i}:${j}`;
    }
  };
  return {
    add(box: GraphBox) {
      for (const cell of cells(box)) {
        const entries = grid.get(cell);
        if (entries) entries.push(box);
        else grid.set(cell, [box]);
      }
    },
    has(box: GraphBox) {
      for (const cell of cells(box)) {
        if (grid.get(cell)?.some((other) => intersects(box, other))) return true;
      }
      return false;
    },
  };
}

function labelChoices(node: TopologyNode, label: GraphLabel) {
  const { x, y, radius } = node;
  const first = label.fontSize * 1.07;
  const last = (label.lines.length - 1) * label.lineHeight + label.fontSize * 0.31;
  const pad = 2.5;
  const gap = radius + 7;
  const half = label.width / 2;
  const middle = y + (first - last) / 2;
  const make = (cx: number, cy: number): PlacedGraphLabel => ({
    ...label,
    x: cx - x,
    y: cy - y,
    box: { x: cx - half - pad, y: cy - first - pad, width: label.width + 2 * pad, height: first + last + 2 * pad },
  });
  return [
    make(x, y + gap + first),
    make(x, y - gap - last),
    make(x + gap + half, middle),
    make(x - gap - half, middle),
  ];
}

/** Reserve all node marks first and then place each label on a free side.
 * At high reading zoom smaller world text exposes more labels without moving
 * any node. Crowded nodes always remain inspectable via the complete list. */
export function placeCanvasLabels(
  graph: TopologyGraph,
  options: { selectedId?: string | null; matchingIds?: ReadonlySet<string>; zoom?: number } = {},
) {
  const { width, height } = graph;
  const compact = width < 540;
  const fontScale = (options.zoom || 1) >= 2.15 ? 0.65 : (options.zoom || 1) >= 1.45 ? 0.82 : 1;
  const result = new Map<string, PlacedGraphLabel>();
  const occupied = occupiedCells();
  for (const { x, y, radius } of graph.nodes) {
    const extent = radius + 3;
    occupied.add({ x: x - extent, y: y - extent, width: 2 * extent, height: 2 * extent });
  }
  const priority = (node: TopologyNode) =>
    (node.id === options.selectedId ? 100 : 0) +
    (node.kind === 'workspace' ? 12 : node.kind === 'tag' ? 9 : 0) +
    (options.matchingIds?.has(node.id) ? 20 : 0) +
    Math.min(node.childCount || 0, 6) + Math.max(0, 4 - node.depth) * 0.5;

  for (const node of [...graph.nodes].sort((a, b) => priority(b) - priority(a))) {
    const font = (node.kind === 'workspace' ? 13.5 : 12.5) * fontScale;
    const tryPlacement = (style: GraphLabel) => style.lines.length
      ? labelChoices(node, style).find(({ box }) =>
        box.x >= 7 && box.y >= 6 &&
        box.x + box.width <= width - 7 && box.y + box.height <= height - 6 &&
        !occupied.has(box),
      ) : undefined;
    const primary = layoutGraphLabel(node.label, font, compact ? 11 : 14);
    const narrow = compact ? 8.4 : 10.2;
    const placed = tryPlacement(primary) ||
      (primary.width > narrow * font && tryPlacement(layoutGraphLabel(node.label, font, narrow))) ||
      tryPlacement(layoutGraphLabel(node.label, font, narrow, 1));
    if (!placed) continue;
    occupied.add(placed.box);
    result.set(node.id, placed);
  }
  return result;
}
