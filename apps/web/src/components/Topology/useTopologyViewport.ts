import { useCallback, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import {
  constrainGraphView,
  FIT_GRAPH_VIEW,
  graphCenter,
  wheelZoomMultiplier,
  zoomGraphAt,
  type GraphBox,
  type GraphPoint,
  type GraphView,
} from './topologyViewport';

type Pointer = { svg: GraphPoint; client: GraphPoint };
type Gesture =
  | { kind: 'pan'; start: Pointer; base: GraphView }
  | { kind: 'pinch'; middle: GraphPoint; distance: number; base: GraphView };

const ZOOM_STEP = 1.18;

function svgPoint(svg: SVGSVGElement, clientX: number, clientY: number): GraphPoint | null {
  const matrix = svg.getScreenCTM();
  if (!matrix) return null;
  const handle = svg.createSVGPoint();
  handle.x = clientX;
  handle.y = clientY;
  const point = handle.matrixTransform(matrix.inverse());
  return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
}

function capture(svg: SVGSVGElement, id: number) {
  if (!svg.hasPointerCapture(id)) {
    try {
      svg.setPointerCapture(id);
    } catch {
      /* The pointer can already have ended. */
    }
  }
}

const midpoint = (a: GraphPoint, b: GraphPoint): GraphPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: GraphPoint, b: GraphPoint) => Math.hypot(a.x - b.x, a.y - b.y);

export function useTopologyViewport(bounds: GraphBox) {
  const [view, setView] = useState(FIT_GRAPH_VIEW);
  const [dragging, setDragging] = useState(false);
  const actual = useRef(FIT_GRAPH_VIEW);
  const viewport = useRef(bounds);
  const unbindWheel = useRef<(() => void) | null>(null);
  const pointers = useRef(new Map<number, Pointer>());
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const lastCursor = useRef<GraphPoint | null>(null);
  viewport.current = bounds;

  const update = useCallback((next: GraphView) => {
    if (next.zoom === actual.current.zoom && next.x === actual.current.x && next.y === actual.current.y)
      return;
    actual.current = next;
    setView(next);
  }, []);

  const reset = useCallback(() => {
    pointers.current.clear();
    gesture.current = null;
    suppressClick.current = false;
    setDragging(false);
    update(FIT_GRAPH_VIEW);
  }, [update]);

  const bind = useCallback(
    (svg: SVGSVGElement | null) => {
      unbindWheel.current?.();
      unbindWheel.current = null;
      if (!svg) return;
      // A dialog portal can mount its SVG after the parent's effect fires.
      // Binding here means the non-passive wheel listener follows the real element.
      const onWheel = (event: WheelEvent) => {
        event.preventDefault();
        event.stopPropagation();
        if (!event.deltaY) return;
        const anchor = svgPoint(svg, event.clientX, event.clientY);
        if (!anchor) return;
        const from = actual.current;
        const factor = wheelZoomMultiplier(event.deltaY, event.deltaMode, svg.clientHeight, event.ctrlKey);
        update(zoomGraphAt(from, from.zoom * factor, viewport.current, anchor));
      };
      // WebKit may represent a desktop trackpad pinch as gesture events instead
      // of a ctrl-wheel stream. Touch pointers still use the pointer path below.
      let webKitGesture: { anchor: GraphPoint; base: GraphView } | null = null;
      const stopBrowserGesture = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
      };
      const onGestureStart = (event: Event) => {
        stopBrowserGesture(event);
        if (pointers.current.size >= 2) return;
        const point = lastCursor.current;
        const anchor = point && svgPoint(svg, point.x, point.y);
        webKitGesture = { anchor: anchor || graphCenter(viewport.current), base: actual.current };
      };
      const onGestureChange = (event: Event) => {
        stopBrowserGesture(event);
        const scale = (event as Event & { scale?: number }).scale;
        if (!webKitGesture || pointers.current.size >= 2 || !scale || !Number.isFinite(scale)) return;
        update(
          zoomGraphAt(
            webKitGesture.base,
            webKitGesture.base.zoom * scale,
            viewport.current,
            webKitGesture.anchor,
          ),
        );
      };
      const onGestureEnd = (event: Event) => {
        stopBrowserGesture(event);
        webKitGesture = null;
      };
      svg.addEventListener('wheel', onWheel, { passive: false });
      svg.addEventListener('gesturestart', onGestureStart, { passive: false });
      svg.addEventListener('gesturechange', onGestureChange, { passive: false });
      svg.addEventListener('gestureend', onGestureEnd, { passive: false });
      unbindWheel.current = () => {
        svg.removeEventListener('wheel', onWheel);
        svg.removeEventListener('gesturestart', onGestureStart);
        svg.removeEventListener('gesturechange', onGestureChange);
        svg.removeEventListener('gestureend', onGestureEnd);
      };
    },
    [update],
  );

  const zoomStep = (direction: number) => {
    const frame = viewport.current;
    const from = actual.current;
    update(
      zoomGraphAt(from, from.zoom * (direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP), frame, graphCenter(frame)),
    );
  };

  const reveal = (point: GraphPoint) => {
    const frame = viewport.current;
    const from = actual.current;
    if (from.x === 0 && from.y === 0 && from.zoom === 1) return;
    const center = graphCenter(frame);
    const position = {
      x: center.x + from.x + (point.x - center.x) * from.zoom,
      y: center.y + from.y + (point.y - center.y) * from.zoom,
    };
    const margin = 35;
    if (
      position.x >= frame.x + margin &&
      position.x <= frame.x + frame.width - margin &&
      position.y >= frame.y + margin &&
      position.y <= frame.y + frame.height - margin
    )
      return;
    update(
      constrainGraphView(
        {
          zoom: from.zoom,
          x: (center.x - point.x) * from.zoom,
          y: (center.y - point.y) * from.zoom,
        },
        frame,
      ),
    );
  };

  const down = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || pointers.current.size >= 2) return;
    const svg = event.currentTarget;
    const point = svgPoint(svg, event.clientX, event.clientY);
    if (!point) return;
    const pointer = { svg: point, client: { x: event.clientX, y: event.clientY } };
    if (pointers.current.size === 0) suppressClick.current = false;
    pointers.current.set(event.pointerId, pointer);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = {
        kind: 'pinch',
        middle: midpoint(a.svg, b.svg),
        distance: Math.max(1, distance(a.svg, b.svg)),
        base: actual.current,
      };
      suppressClick.current = true;
      setDragging(true);
      for (const id of pointers.current.keys()) capture(svg, id);
    } else {
      gesture.current = { kind: 'pan', start: pointer, base: actual.current };
      // Preserve a single click on SVG nodes; capture a drag once it moves.
      if (!(event.target as Element).closest('[data-graph-node]')) capture(svg, event.pointerId);
    }
  };

  const move = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType !== 'touch') lastCursor.current = { x: event.clientX, y: event.clientY };
    const active = gesture.current;
    if (!active || !pointers.current.has(event.pointerId)) return;
    const svg = event.currentTarget;
    const point = svgPoint(svg, event.clientX, event.clientY);
    if (!point) return;
    const pointer = { svg: point, client: { x: event.clientX, y: event.clientY } };
    pointers.current.set(event.pointerId, pointer);
    if (active.kind === 'pinch') {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const nextZoom = (active.base.zoom * distance(a.svg, b.svg)) / active.distance;
      update(zoomGraphAt(active.base, nextZoom, viewport.current, active.middle, midpoint(a.svg, b.svg)));
      return;
    }
    if (!suppressClick.current && distance(pointer.client, active.start.client) < 4) return;
    suppressClick.current = true;
    setDragging(true);
    capture(svg, event.pointerId);
    update(
      constrainGraphView(
        {
          zoom: active.base.zoom,
          x: active.base.x + point.x - active.start.svg.x,
          y: active.base.y + point.y - active.start.svg.y,
        },
        viewport.current,
      ),
    );
  };

  const up = (event: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    const left = pointers.current.values().next().value as Pointer | undefined;
    gesture.current = left ? { kind: 'pan', start: left, base: actual.current } : null;
    if (!left) setDragging(false);
  };

  const clickCapture = (event: MouseEvent<SVGSVGElement>) => {
    if (!suppressClick.current) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const key = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomStep(1);
      return;
    }
    if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomStep(-1);
      return;
    }
    if (event.key === '0' || event.key === 'Home') {
      event.preventDefault();
      reset();
      return;
    }
    const nudge = event.shiftKey ? 96 : 32;
    const delta: Record<string, GraphPoint> = {
      ArrowUp: { x: 0, y: -nudge },
      ArrowDown: { x: 0, y: nudge },
      ArrowLeft: { x: -nudge, y: 0 },
      ArrowRight: { x: nudge, y: 0 },
    };
    const offset = delta[event.key];
    if (!offset) return;
    event.preventDefault();
    const from = actual.current;
    update(constrainGraphView({ ...from, x: from.x + offset.x, y: from.y + offset.y }, viewport.current));
  };

  return { view, dragging, reset, zoomStep, reveal, bind, down, move, up, clickCapture, key };
}
