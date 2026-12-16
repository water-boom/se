import type { TopologyGraph } from './topologyGraph';

export type GraphPoint = { x: number; y: number };
export type GraphBox = GraphPoint & { width: number; height: number };
export type GraphView = GraphPoint & { zoom: number };
export const MIN_GRAPH_ZOOM = 0.45;
export const MAX_GRAPH_ZOOM = 3;
export const FIT_GRAPH_VIEW: GraphView = { x: 0, y: 0, zoom: 1 };

const LABEL_START = 18;
const LABEL_LIMIT = 3;
const FRAME_PADDING = 24;

export interface GraphLabel {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  width: number;
  height: number;
}

function letterWidth(char: string, fontSize: number) {
  const value = char.codePointAt(0) || 0;
  if (/\s/u.test(char)) return fontSize * 0.38;
  if (value >= 0x100) return fontSize * 1.12;
  if (/[WM@#%&]/.test(char)) return fontSize * 0.95;
  return fontSize * (/[il.,:;!|'\x60]/.test(char) ? 0.38 : 0.73);
}

function textWidth(text: string, fontSize: number) {
  return Array.from(text).reduce((sum, char) => sum + letterWidth(char, fontSize), 0);
}

const wordSegments =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
const hardBreak = /[｜|：:]/u;
const softBreak = /[、，,；;。！？!？]/u;
const closingPunctuation = /[｜|：:、，,；;。！？!?.）)】》”’]/u;
const openingPunctuation = /[（(【《“‘]/u;
const latinWord = /[a-zA-Z0-9]/;

function balanceGraphLabel(
  text: string,
  chars: string[],
  fontSize: number,
  budget: number,
  lineCount: number,
) {
  const offsets = [0];
  const widths = [0];
  for (const char of chars) {
    offsets.push(offsets[offsets.length - 1]! + char.length);
    widths.push(widths[widths.length - 1]! + letterWidth(char, fontSize));
  }
  const wordStarts = wordSegments
    ? new Set(Array.from(wordSegments.segment(text), ({ index }) => index))
    : null;
  const average = widths[chars.length]! / lineCount;
  const memo = new Map<string, { lines: string[]; score: number } | null>();
  const preferredBreak = (previous: string, next: string, spaced: boolean, index: number) => {
    if (closingPunctuation.test(next) || openingPunctuation.test(previous)) return 64;
    if (hardBreak.test(previous)) return -32;
    if (softBreak.test(previous)) return -16;
    if (spaced) return -11;
    if (wordStarts?.has(offsets[index]!)) return -7;
    return latinWord.test(previous) && latinWord.test(next) ? 14 : 0;
  };

  // Preserve the greedy layout's line count and its maximum width. Within those
  // bounds, fit whole clauses where practical; otherwise prefer balanced rows.
  const solve = (start: number, left: number): { lines: string[]; score: number } | null => {
    const key = start + ':' + left;
    if (memo.has(key)) return memo.get(key) ?? null;
    let best: { lines: string[]; score: number } | null = null;
    const minimumEnd = left === 1 ? chars.length : start + 1;
    const maximumEnd = left === 1 ? chars.length : chars.length - left + 1;
    for (let end = minimumEnd; end <= maximumEnd; end++) {
      if (chars[end] === ' ') continue; // Give a separator space to the first row.
      const spaced = chars[end - 1] === ' ';
      const last = spaced ? end - 1 : end;
      const width = widths[last]! - widths[start]!;
      if (width > budget + 0.000001) break;
      if (last <= start) continue;
      const rest = left > 1 ? solve(end, left - 1) : { lines: [], score: 0 };
      if (!rest) continue;
      const short = last - start <= 2 ? 150 : 0;
      const breakScore = left > 1 ? preferredBreak(chars[last - 1] || '', chars[end] || '', spaced, end) : 0;
      const score = ((width - average) / fontSize) ** 2 + short + breakScore + rest.score;
      if (!best || score < best.score) {
        best = { lines: [text.slice(offsets[start], offsets[last]), ...rest.lines], score };
      }
    }
    memo.set(key, best);
    return best;
  };

  return solve(0, lineCount)?.lines;
}

/** Give SVG labels a finite footprint without hiding the full title from the node list. */
export function layoutGraphLabel(raw: string, fontSize: number): GraphLabel {
  const budget = fontSize * 14.5;
  const text = raw.trim().replace(/\s+/g, ' ');
  const chars = Array.from(text);
  const lines: string[] = [];
  let line = '';
  let width = 0;
  let consumed = 0;
  for (const char of chars) {
    const charWidth = letterWidth(char, fontSize);
    if (width + charWidth > budget && line) {
      lines.push(line.trimEnd());
      if (lines.length >= LABEL_LIMIT) break;
      line = '';
      width = 0;
    }
    if (line || char !== ' ') {
      line += char;
      width += charWidth;
    }
    consumed++;
  }
  if (line && lines.length < LABEL_LIMIT) lines.push(line.trimEnd());
  if (consumed < chars.length) {
    const last = Array.from(lines[LABEL_LIMIT - 1] || '');
    while (textWidth(last.join('') + '…', fontSize) > budget) last.pop();
    lines[LABEL_LIMIT - 1] = last.join('').trimEnd() + '…';
  }
  const balanced =
    consumed === chars.length && lines.length > 1
      ? (balanceGraphLabel(text, chars, fontSize, budget, lines.length) ?? lines)
      : lines;
  const lineHeight = fontSize + 4;
  return {
    lines: balanced,
    fontSize,
    lineHeight,
    width: Math.max(0, ...balanced.map((item) => textWidth(item, fontSize))),
    height: LABEL_START + Math.max(0, balanced.length - 1) * lineHeight + fontSize * 0.38,
  };
}

export function fitTopologyBounds(graph: TopologyGraph, labels: ReadonlyMap<string, GraphLabel>): GraphBox {
  if (!graph.nodes.length) {
    return { x: graph.width / 2 - 230, y: graph.height / 2 - 145, width: 460, height: 290 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const node of graph.nodes) {
    const label = labels.get(node.id);
    const side = Math.max(node.radius + 8, (label?.width || 0) / 2 + 4);
    minX = Math.min(minX, node.x - side - FRAME_PADDING);
    maxX = Math.max(maxX, node.x + side + FRAME_PADDING);
    minY = Math.min(minY, node.y - node.radius - 8 - FRAME_PADDING);
    maxY = Math.max(maxY, node.y + node.radius + (label?.height || 0) + FRAME_PADDING);
  }
  const width = Math.max(460, maxX - minX);
  const height = Math.max(290, maxY - minY);
  return { x: (minX + maxX - width) / 2, y: (minY + maxY - height) / 2, width, height };
}

export function graphCenter(box: GraphBox): GraphPoint {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const clamp = (number: number, low: number, high: number) => Math.min(high, Math.max(low, number));

/** Keep a minimum area of the fitted frame reachable by drag, even at high magnification. */
export function constrainGraphView(view: GraphView, box: GraphBox): GraphView {
  const zoom = clamp(view.zoom, MIN_GRAPH_ZOOM, MAX_GRAPH_ZOOM);
  const xLimit = (box.width * (1 + zoom)) / 2 - Math.min(48, box.width / 6);
  const yLimit = (box.height * (1 + zoom)) / 2 - Math.min(48, box.height / 6);
  return {
    zoom,
    x: clamp(view.x, -xLimit, xLimit),
    y: clamp(view.y, -yLimit, yLimit),
  };
}

/** Set zoom and translation together so anchorBefore stays under anchorAfter. */
export function zoomGraphAt(
  view: GraphView,
  zoomWanted: number,
  box: GraphBox,
  anchorBefore: GraphPoint,
  anchorAfter = anchorBefore,
): GraphView {
  const zoom = clamp(Number.isFinite(zoomWanted) ? zoomWanted : view.zoom, MIN_GRAPH_ZOOM, MAX_GRAPH_ZOOM);
  const scale = zoom / view.zoom;
  const center = graphCenter(box);
  return constrainGraphView(
    {
      zoom,
      x: anchorAfter.x - center.x - (anchorBefore.x - center.x - view.x) * scale,
      y: anchorAfter.y - center.y - (anchorBefore.y - center.y - view.y) * scale,
    },
    box,
  );
}

export function wheelZoomMultiplier(delta: number, mode: number, pagePixels: number, isPinch: boolean) {
  const pixels = delta * (mode === 1 ? 16 : mode === 2 ? pagePixels : 1);
  // Wheel notches have relatively large deltas; a trackpad supplies smaller continuous
  // deltas, with ctrlKey set for pinch in browsers that represent it as a wheel event.
  return Math.exp(-clamp(pixels, -180, 180) * (isPinch ? 0.008 : 0.0025));
}
