import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Clock,
  FolderTree,
  Lock,
  Maximize2,
  Minus,
  Network,
  Plus,
  Search,
  Share2,
  Shield,
  Tag as TagIcon,
  X,
} from 'lucide-react';
import { isAtLeastEdit } from '@syncnote/shared';
import { cn } from '../../lib/utils';
import { kbStore, type ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { formatIndexDate } from '../Dashboard/portalIndex';
import { DocEmblemIcon } from '../Editor/emblems';
import { KnowledgeReviewBadge } from '../KnowledgeReview/KnowledgeReviewBadge';
import { resolveKnowledgeReviewStatus } from '../KnowledgeReview/knowledgeReviewStatus';
import { useKnowledgeReviewIndex } from '../KnowledgeReview/useKnowledgeReviewIndex';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui';
import { isDocStale, STALE_DOC_DAYS } from '../Dashboard/dashboardInsights';
import { graphCenter, MAX_GRAPH_ZOOM, MIN_GRAPH_ZOOM } from './topologyViewport';
import { DEFAULT_CANVAS_SIZE, fitCanvasNodes, placeCanvasLabels } from './topologyCanvasLayout';
import { useTopologyViewport } from './useTopologyViewport';
import {
  buildTopologyGraph,
  collectHighlightedGraphSet,
  findRelatedDocsByTags,
  matchesTopologyFilter,
  type TopologyFilterMode,
  type TopologyLayoutMode,
  type TopologyNode,
} from './topologyGraph';

export interface KnowledgeTopologyModalProps {
  isOpen: boolean;
  initialFocusDocId?: string;
  onClose: () => void;
  onSelectDoc: (docId: string) => void;
  onOpenShare?: (docId: string) => void;
}

const LIST_PAGE_SIZE = 24;

function edgePath(source: TopologyNode, target: TopologyNode, curved: boolean) {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return `M${source.x} ${source.y}L${target.x} ${target.y}`;
  const start = Math.min(distance * 0.42, source.radius + 2) / distance;
  const end = Math.min(distance * 0.42, target.radius + 2) / distance;
  const from = `${source.x + dx * start} ${source.y + dy * start}`;
  const to = `${target.x - dx * end} ${target.y - dy * end}`;
  if (!curved) return `M ${from} L ${to}`;
  const bow = Math.min(distance * 0.13, 28) / distance;
  const ctrlX = (source.x + target.x) / 2 - dy * bow;
  const ctrlY = (source.y + target.y) / 2 + dx * bow;
  return `M ${from} Q ${ctrlX} ${ctrlY} ${to}`;
}

const EDGE_INK = 'color-mix(in srgb, var(--nt-muted) 82%, var(--nt-canvas))';
const tagInk = (color?: string) =>
  color && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)
    ? `color-mix(in srgb, var(--nt-muted) 69%, ${color})`
    : EDGE_INK;

const FILTERS: Array<{ value: TopologyFilterMode; label: string }> = [
  { value: 'all', label: '全部页面' },
  { value: 'locked', label: '已定稿' },
  { value: 'stale', label: '久未更新（未定稿）' },
  { value: 'restricted', label: '受限页面' },
];

function NodeListRow({
  doc,
  hint,
  onClick,
}: {
  doc: ExtendedDocNode;
  hint?: ReactNode;
  onClick: () => void;
}) {
  return (
    <li className="border-b border-line">
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-2 rounded-md px-1 py-2 text-left hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <DocEmblemIcon icon={doc.icon} size={15} className="shrink-0 text-ink-muted" />
        <span className="min-w-0 flex-1">
          <strong className="block break-words text-[13px] font-semibold leading-snug text-ink">
            {doc.title || '未命名知识页'}
          </strong>
          {hint && <span className="mt-0.5 block break-words text-xs text-ink-muted">{hint}</span>}
        </span>
        {doc.isLocked && (
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-ink-muted">
            <Lock size={12} aria-hidden="true" />
            <span className="sr-only">已定稿</span>
          </span>
        )}
      </button>
    </li>
  );
}

export function KnowledgeTopologyModal({
  isOpen,
  initialFocusDocId,
  onClose,
  onSelectDoc,
  onOpenShare,
}: KnowledgeTopologyModalProps) {
  const [layoutMode, setLayoutMode] = useState<TopologyLayoutMode>('hierarchy');
  const [filterMode, setFilterMode] = useState<TopologyFilterMode>('all');
  const [selectedTagId, setSelectedTagId] = useState('');
  const [query, setQuery] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [listLimit, setListLimit] = useState(LIST_PAGE_SIZE);
  const [mobileCanvas, setMobileCanvas] = useState(false);
  const [canvasSize, setCanvasSize] = useState(DEFAULT_CANVAS_SIZE);
  const canvasObserver = useRef<ResizeObserver | null>(null);
  const canvasElement = useRef<HTMLDivElement | null>(null);
  const syncCanvasSize = useCallback(() => {
    const element = canvasElement.current;
    if (!element) return;
    const width = element.clientWidth;
    const height = element.clientHeight;
    if (width < 80 || height < 36) return; // The default mobile list hides the SVG.
    setCanvasSize((previous) => (
      previous.width === width && previous.height === height ? previous : { width, height }
    ));
  }, []);
  const measureCanvas = useCallback((element: HTMLDivElement | null) => {
    canvasElement.current = element;
    canvasObserver.current?.disconnect();
    canvasObserver.current = null;
    if (!element) return;
    syncCanvasSize();
    if (typeof ResizeObserver === 'undefined') return;
    canvasObserver.current = new ResizeObserver(syncCanvasSize);
    canvasObserver.current.observe(element);
  }, [syncCanvasSize]);
  // The mobile panel is already mounted but display:none before expansion.
  // Read its new size at the visibility commit, not one old-size paint later.
  useLayoutEffect(syncCanvasSize, [isOpen, mobileCanvas, syncCanvasSize]);
  const [snapshot, setSnapshot] = useState(() => ({
    docs: [...kbStore.getAllDocs()],
    roots: [...kbStore.getTree()],
    tags: [...kbStore.getTags()],
  }));

  const activeWorkspace = kbStore.getActiveWorkspace();
  const workspaceId = activeWorkspace?.id;
  const searchInputId = useId();
  const patternId = useId();
  const filtersLabelId = useId();
  const tagsLabelId = useId();
  const canvasHelpId = useId();
  const listHeading = useRef<HTMLHeadingElement>(null);
  const shouldFocus = useRef(false);
  const inspector = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const sync = () =>
      setSnapshot({
        docs: [...kbStore.getAllDocs()],
        roots: [...kbStore.getTree()],
        tags: [...kbStore.getTags()],
      });
    sync();
    const unsubscribe = kbStore.subscribe(sync);
    setSelectedNodeId(initialFocusDocId || null);
    setHoveredNodeId(null);
    setLayoutMode('hierarchy');
    setFilterMode('all');
    setQuery('');
    setSelectedTagId('');
    setMobileCanvas(false);
    return unsubscribe;
  }, [isOpen, initialFocusDocId, workspaceId]);

  const allDocs = snapshot.docs;
  const logicalGraph = useMemo(
    () =>
      buildTopologyGraph({
        mode: layoutMode,
        workspaceName: activeWorkspace?.name || '团队知识库',
        rootDocs: snapshot.roots,
        allDocs,
        tags: snapshot.tags,
      }),
    [layoutMode, activeWorkspace?.name, snapshot],
  );
  const graph = useMemo(() => fitCanvasNodes(logicalGraph, canvasSize), [logicalGraph, canvasSize]);
  const byId = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph]);
  const tagMap = useMemo(() => new Map(snapshot.tags.map((tag) => [tag.id, tag])), [snapshot.tags]);
  const availableTags = useMemo(() => {
    const ids = new Set(allDocs.flatMap((doc) => doc.tags ?? []));
    return snapshot.tags.filter((tag) => ids.has(tag.id));
  }, [allDocs, snapshot.tags]);
  const matchingDocs = useMemo(
    () => allDocs.filter((doc) => matchesTopologyFilter(doc, filterMode, selectedTagId, query)),
    [allDocs, filterMode, selectedTagId, query],
  );
  const matchingIds = useMemo(() => new Set(matchingDocs.map(({ id }) => id)), [matchingDocs]);
  const hasFilter = filterMode !== 'all' || Boolean(selectedTagId || query.trim());
  const focusId = hoveredNodeId || selectedNodeId;
  const highlighted = useMemo(() => collectHighlightedGraphSet(graph, focusId), [graph, focusId]);
  const selectedNode = selectedNodeId ? byId.get(selectedNodeId) : undefined;
  const selectedDoc = selectedNode?.doc;
  const selectedTag = selectedNode?.kind === 'tag' ? selectedNode : undefined;
  const review = useKnowledgeReviewIndex(
    selectedDoc ? [selectedDoc] : [],
    isOpen && kbStore.isOnline(),
    workspaceId,
  );
  const reviewStatus = selectedDoc
    ? resolveKnowledgeReviewStatus(review.reviews.get(selectedDoc.id), selectedDoc.reviewAt)
    : 'UNKNOWN';
  const path = selectedDoc
    ? kbStore
        .getBreadcrumbTrail(selectedDoc.id)
        .slice(0, -1)
        .map((item) => item.title)
        .join(' / ')
    : '';
  const related = useMemo(
    () => (selectedDoc ? findRelatedDocsByTags(selectedDoc.id, allDocs, snapshot.tags, 4) : []),
    [selectedDoc, allDocs, snapshot.tags],
  );
  const viewBox = useMemo(() => ({ x: 0, y: 0, ...canvasSize }), [canvasSize]);
  const center = graphCenter(viewBox);
  const canvas = useTopologyViewport(viewBox);
  const {
    view: { zoom, x: panX, y: panY },
    reset: resetView,
  } = canvas;
  const labelDetail = zoom >= 2.15 ? 2.15 : zoom >= 1.45 ? 1.45 : 1;
  const labels = useMemo(
    () => placeCanvasLabels(graph, {
      selectedId: selectedNodeId,
      matchingIds: hasFilter ? matchingIds : undefined,
      zoom: labelDetail,
    }),
    [graph, hasFilter, labelDetail, matchingIds, selectedNodeId],
  );

  useLayoutEffect(() => {
    resetView();
  }, [isOpen, initialFocusDocId, workspaceId, canvasSize, resetView]);
  const canOpenShare = Boolean(
    selectedDoc && onOpenShare && isAtLeastEdit(kbStore.getDocEffectivePermission(selectedDoc.id)),
  );
  const matchingTagDocs = useMemo(() => {
    if (!selectedTag) return [];
    return matchingDocs.filter((item) =>
      selectedTag.id === 'tag:__untagged__'
        ? !item.tags?.length
        : Boolean(selectedTag.tag && item.tags?.includes(selectedTag.tag.id)),
    );
  }, [selectedTag, matchingDocs]);

  useEffect(() => {
    setListLimit(LIST_PAGE_SIZE);
  }, [layoutMode, filterMode, selectedTagId, query, selectedNodeId]);
  useEffect(() => {
    if (shouldFocus.current) {
      shouldFocus.current = false;
      listHeading.current?.focus();
    }
  }, [selectedNodeId]);

  const setLayout = (next: TopologyLayoutMode) => {
    setLayoutMode(next);
    setHoveredNodeId(null);
    if (next === 'hierarchy' && selectedTag) setSelectedNodeId(null);
    resetView();
  };
  const inspect = (id: string | null, focus = false) => {
    shouldFocus.current = focus && selectedNodeId !== id;
    setSelectedNodeId(id);
    if (focus && id) {
      const node = byId.get(id);
      if (node) canvas.reveal(node);
    }
  };
  const openDoc = (id: string) => {
    onSelectDoc(id);
    onClose();
  };
  const resetFilters = () => {
    setFilterMode('all');
    setQuery('');
    setSelectedTagId('');
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex h-[min(820px,calc(100dvh-1.5rem))] w-[calc(100vw-1rem)] max-w-[1360px] flex-col overflow-hidden rounded-lg bg-surface p-0">
        <header className="flex shrink-0 items-start justify-between gap-2 border-b border-line px-3 py-2.5 sm:px-4">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-md bg-accent-soft text-accent">
              <Network size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="text-[16px] font-semibold text-ink">知识拓扑图谱</DialogTitle>
              <DialogDescription className="truncate text-xs text-ink-muted">
                {activeWorkspace?.name || '当前空间'} · 探索知识的目录关系与标签关联
              </DialogDescription>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={onClose}
            aria-label="关闭知识拓扑图谱"
          >
            <X size={16} aria-hidden="true" />
          </Button>
        </header>
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line px-3 py-2 sm:px-4">
          <div
            className="flex items-center gap-0.5 rounded-md border border-line p-0.5"
            role="group"
            aria-label="图谱布局"
          >
            <Button
              size="sm"
              variant={layoutMode === 'hierarchy' ? 'subtle' : 'ghost'}
              aria-pressed={layoutMode === 'hierarchy'}
              onClick={() => setLayout('hierarchy')}
            >
              <FolderTree size={13} aria-hidden="true" /> 目录关系
            </Button>
            <Button
              size="sm"
              variant={layoutMode === 'tagCluster' ? 'subtle' : 'ghost'}
              aria-pressed={layoutMode === 'tagCluster'}
              onClick={() => setLayout('tagCluster')}
            >
              <TagIcon size={13} aria-hidden="true" /> 标签关联
            </Button>
          </div>
          <div className="relative min-w-[140px] flex-1 sm:max-w-[224px]">
            <label htmlFor={searchInputId} className="sr-only">
              在图谱中检索文档标题
            </label>
            <Search
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted"
            />
            <input
              id={searchInputId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  !event.nativeEvent.isComposing &&
                  query.trim() &&
                  matchingDocs[0]
                ) {
                  event.preventDefault();
                  inspect(matchingDocs[0].id, true);
                }
              }}
              placeholder="定位页面标题…"
              className="nt-input h-8 w-full rounded-md pl-8 pr-2 text-[13px]"
            />
          </div>
          <label id={filtersLabelId} className="sr-only">
            图谱页面状态
          </label>
          <Select
            value={filterMode}
            onValueChange={(value) => setFilterMode(value as TopologyFilterMode)}
          >
            <SelectTrigger
              aria-labelledby={filtersLabelId}
              className="h-8 w-auto min-w-[108px] max-w-[140px] text-xs"
            >
              <SelectValue>{(FILTERS.find((item) => item.value === filterMode)?.label) || '全部页面'}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {FILTERS.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {availableTags.length > 0 && (
            <>
              <label id={tagsLabelId} className="sr-only">
                筛选图谱标签
              </label>
              <Select
                value={selectedTagId || "__all_tags__"}
                onValueChange={(value) => setSelectedTagId(value === "__all_tags__" ? '' : value)}
              >
                <SelectTrigger
                  aria-labelledby={tagsLabelId}
                  className="h-8 w-auto min-w-[108px] max-w-[135px] text-xs"
                >
                  <SelectValue>{selectedTagId ? (availableTags.find((tag) => tag.id === selectedTagId)?.name || selectedTagId) : '全部标签'}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all_tags__">全部标签</SelectItem>
                  {availableTags.map((tag) => (
                    <SelectItem key={tag.id} value={tag.id}>
                      {tag.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
          {hasFilter && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              清除
            </Button>
          )}
          {allDocs.length > 0 && (
            <Button
              variant="outline"
              className="ml-auto lg:hidden"
              onClick={() => setMobileCanvas((shown) => !shown)}
              aria-pressed={mobileCanvas}
            >
              {mobileCanvas ? '收起图形' : '查看图形'}
            </Button>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <section
            aria-label="图谱画布"
            className={cn(
              'min-h-0 flex-[0_0_56%] flex-col border-b border-line bg-canvas lg:flex lg:flex-1 lg:border-b-0 lg:border-r',
              mobileCanvas ? 'flex' : 'hidden',
            )}
          >
            {allDocs.length === 0 ? (
              <p role="status" className="m-auto max-w-[34ch] px-4 text-center text-sm text-ink-muted">
                当前空间没有可展示的页面。
              </p>
            ) : (
              <>
                <div ref={measureCanvas} className="relative min-h-0 flex-1 overflow-hidden">
                  <svg
                    ref={canvas.bind}
                    role="img"
                    aria-label="目录与标签关系图，可以在相邻的节点列表用键盘操作"
                    aria-describedby={canvasHelpId}
                    tabIndex={0}
                    viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
                    onPointerDown={canvas.down}
                    onPointerMove={canvas.move}
                    onPointerUp={canvas.up}
                    onPointerCancel={canvas.up}
                    onLostPointerCapture={canvas.up}
                    onClickCapture={canvas.clickCapture}
                    onDoubleClickCapture={canvas.clickCapture}
                    onKeyDown={canvas.key}
                    style={{ touchAction: 'none', overscrollBehavior: 'none' }}
                    className={cn(
                      'h-full w-full select-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                      canvas.dragging ? 'cursor-grabbing' : 'cursor-grab',
                    )}
                  >
                    <defs>
                      <pattern id={patternId} width={22} height={22} patternUnits="userSpaceOnUse">
                        <circle cx={2} cy={2} r={0.86} fill="var(--nt-line-strong)" opacity={0.62} />
                      </pattern>
                    </defs>
                    <rect
                      x={viewBox.x}
                      y={viewBox.y}
                      width={viewBox.width}
                      height={viewBox.height}
                      fill={`url(#${patternId})`}
                    />
                    <g
                      data-graph-world=""
                      transform={`translate(${panX} ${panY}) translate(${center.x} ${center.y}) scale(${zoom}) translate(${-center.x} ${-center.y})`}
                    >
                      {graph.edges.map((edge) => {
                        const source = byId.get(edge.sourceId);
                        const target = byId.get(edge.targetId);
                        if (!source || !target) return null;
                        const emphasized = Boolean(focusId && highlighted.edgeIds.has(edge.id));
                        const dimmed =
                          Boolean(focusId && !emphasized) ||
                          (hasFilter && target.kind === 'doc' && !matchingIds.has(target.id));
                        return (
                          <path
                            key={edge.id}
                            data-graph-edge=""
                            d={edgePath(source, target, edge.kind === 'tag')}
                            fill="none"
                            stroke={emphasized ? 'var(--nt-accent)' : edge.kind === 'tag' ? tagInk(edge.color) : EDGE_INK}
                            strokeWidth={emphasized ? 2.3 : 1.4}
                            vectorEffect="non-scaling-stroke"
                            opacity={dimmed ? 0.26 : emphasized ? 1 : 0.91}
                          />
                        );
                      })}
                      {graph.nodes.map((node) => {
                        const active = selectedNodeId === node.id;
                        const hovered = hoveredNodeId === node.id;
                        const dimmed =
                          (focusId && !highlighted.nodeIds.has(node.id)) ||
                          (hasFilter && node.kind === 'doc' && !matchingIds.has(node.id));
                        const workspace = node.kind === 'workspace';
                        const tag = node.kind === 'tag';
                        const label = labels.get(node.id);
                        return (
                          <g
                            key={node.id}
                            data-graph-node=""
                            className="cursor-pointer"
                            transform={`translate(${node.x} ${node.y})`}
                            onMouseEnter={() => setHoveredNodeId(node.id)}
                            onMouseLeave={() => setHoveredNodeId(null)}
                            onClick={() => {
                              inspect(workspace ? null : node.id);
                              if (!workspace && inspector.current) inspector.current.scrollTop = 0;
                            }}
                            onDoubleClick={() => node.doc && openDoc(node.doc.id)}
                          >
                            <title>
                              {node.label}
                              {node.doc?.isLocked ? '（已定稿）' : ''}
                            </title>
                            <g opacity={dimmed ? 0.42 : 1}>
                              <circle
                                r={Math.max(12, node.radius)}
                                fill="transparent"
                                aria-hidden="true"
                                className="[@media(pointer:coarse)]:block hidden"
                              />
                              {(active || hovered) && (
                                <circle
                                  r={node.radius + 5}
                                  fill="none"
                                  stroke="var(--nt-accent)"
                                  strokeWidth={1.5}
                                  vectorEffect="non-scaling-stroke"
                                />
                              )}
                              <circle
                                r={node.radius}
                                fill="var(--nt-surface)"
                                stroke={
                                  active || hovered || workspace
                                    ? 'var(--nt-accent)'
                                    : tag || node.color ? tagInk(node.color) : EDGE_INK
                                }
                                strokeWidth={workspace ? 2 : 1.55}
                                vectorEffect="non-scaling-stroke"
                              />
                              {workspace && <circle r={3.7} fill="var(--nt-accent)" />}
                              {tag && <circle r={3.4} fill={tagInk(node.color)} />}
                              {node.doc && (
                                <circle
                                  r={node.doc.isLocked ? 3.4 : 2.4}
                                  fill={
                                    node.doc.isLocked ? 'var(--nt-muted)' : node.color || 'var(--nt-accent)'
                                  }
                                />
                              )}
                              {node.doc?.isRestricted && (
                                <circle
                                  cx={node.radius * 0.73}
                                  cy={-node.radius * 0.73}
                                  r={3}
                                  fill="var(--nt-status-danger)"
                                  stroke="var(--nt-surface)"
                                />
                              )}
                              {!node.doc?.isLocked && node.doc && isDocStale(node.doc.updatedAt) && (
                                <circle
                                  cx={-node.radius * 0.73}
                                  cy={-node.radius * 0.73}
                                  r={3}
                                  fill="var(--nt-status-wip)"
                                  stroke="var(--nt-surface)"
                                />
                              )}
                              {label && (
                                <text
                                  data-graph-label=""
                                  y={label.y}
                                  textAnchor="middle"
                                  fontSize={label.fontSize}
                                  fontWeight={active || workspace ? 650 : 530}
                                  fill="var(--nt-ink)"
                                  stroke="var(--nt-canvas)"
                                  strokeWidth={3}
                                  strokeLinejoin="round"
                                  paintOrder="stroke"
                                >
                                  {label.lines.map((line, i) => (
                                    <tspan key={i} x={label.x} dy={i === 0 ? 0 : label.lineHeight}>
                                      {line}
                                    </tspan>
                                  ))}
                                </text>
                              )}
                            </g>
                          </g>
                        );
                      })}
                    </g>
                  </svg>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-t border-line bg-surface px-2.5 py-1.5">
                  <p id={canvasHelpId} className="text-xs text-ink-muted">
                    <span className="hidden sm:inline">滚轮缩放 · 拖动平移</span>
                    <span className="sm:hidden">双指缩放 · 拖动平移</span>
                    {labels.size < graph.nodes.length && (
                      <span className="block">其余标题见节点列表</span>
                    )}
                    <span className="sr-only">画布聚焦时，加减键缩放，0 键适应画布，方向键平移。</span>
                  </p>
                  <div className="flex items-center gap-0.5" role="group" aria-label="图谱缩放控制">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9"
                      onClick={() => canvas.zoomStep(-1)}
                      aria-label="缩小图谱"
                      title="缩小图谱 (-)"
                      disabled={zoom <= MIN_GRAPH_ZOOM}
                    >
                      <Minus size={14} aria-hidden="true" />
                    </Button>
                    <span className="min-w-9 text-center text-xs tabular-nums text-ink-muted">
                      {Math.round(zoom * 100)}%
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9"
                      onClick={() => canvas.zoomStep(1)}
                      aria-label="放大图谱"
                      title="放大图谱 (+)"
                      disabled={zoom >= MAX_GRAPH_ZOOM}
                    >
                      <Plus size={14} aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="min-h-9"
                      onClick={resetView}
                      title="适应画布并重置位置和缩放 (0)"
                      aria-label="适应画布（重置视图）"
                    >
                      <Maximize2 size={14} aria-hidden="true" /> 适应画布
                    </Button>
                  </div>
                </div>
              </>
            )}
          </section>

          <aside
            ref={inspector}
            aria-label="图谱节点详情检查器"
            className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-surface p-3.5 lg:w-[clamp(270px,24%,324px)] lg:flex-initial"
          >
            {(selectedTag || selectedDoc) && (
              <Button
                variant="ghost"
                size="sm"
                className="mb-2 px-1 text-accent"
                onClick={() => inspect(null, true)}
              >
                <ArrowLeft size={13} aria-hidden="true" /> 返回节点列表
              </Button>
            )}
            {selectedDoc ? (
              <div className="space-y-3">
                <div>
                  <h3
                    ref={listHeading}
                    tabIndex={-1}
                    className="break-words text-[16px] font-semibold leading-snug text-ink focus:outline-none"
                  >
                    {selectedDoc.title || '未命名知识页'}
                  </h3>
                  <p className="mt-1 break-words text-xs text-ink-muted">{path || '空间根目录'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <KnowledgeReviewBadge status={reviewStatus} />
                  {selectedDoc.isLocked && (
                    <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                      <Lock size={12} aria-hidden="true" /> 已定稿
                    </span>
                  )}
                  {selectedDoc.isRestricted && (
                    <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                      <Shield size={12} aria-hidden="true" /> 受限
                    </span>
                  )}
                  {!selectedDoc.isLocked && isDocStale(selectedDoc.updatedAt) && (
                    <span className="inline-flex items-center gap-1 text-xs text-status-wip">
                      <Clock size={12} aria-hidden="true" /> 超 {STALE_DOC_DAYS} 天未更新
                    </span>
                  )}
                </div>
                {review.error && (
                  <p role="status" className="text-xs text-ink-muted">
                    核验状态读取失败{' '}
                    <button
                      type="button"
                      className="rounded px-1 text-accent focus-visible:outline focus-visible:outline-accent"
                      onClick={review.refresh}
                    >
                      重试
                    </button>
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                  <span>{selectedDoc.children?.length || 0} 篇子页</span>
                  {formatIndexDate(selectedDoc.updatedAt) && (
                    <time dateTime={selectedDoc.updatedAt}>
                      更新于 {formatIndexDate(selectedDoc.updatedAt, true)}
                    </time>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="accent" onClick={() => openDoc(selectedDoc.id)}>
                    <BookOpen size={14} aria-hidden="true" /> 打开文档
                  </Button>
                  {canOpenShare && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        onOpenShare?.(selectedDoc.id);
                        onClose();
                      }}
                    >
                      <Share2 size={14} aria-hidden="true" /> 分享与权限
                    </Button>
                  )}
                </div>

                {Boolean(selectedDoc.tags?.length) && (
                  <section className="space-y-1.5 border-t border-line pt-2">
                    <h4 className="text-xs font-semibold text-ink">所属标签</h4>
                    <div className="flex flex-wrap gap-1">
                      {selectedDoc.tags?.map((id) => {
                        const tag = tagMap.get(id);
                        return (
                          tag && (
                            <Button
                              key={id}
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setLayout('tagCluster');
                                inspect(`tag:${id}`, true);
                              }}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: tag.color }}
                                aria-hidden="true"
                              />
                              {tag.name}
                            </Button>
                          )
                        );
                      })}
                    </div>
                  </section>
                )}
                {related.length > 0 && (
                  <section aria-label="同标签的关联知识" className="border-t border-line pt-2.5">
                    <h4 className="text-xs font-semibold text-ink">同标签的关联知识</h4>
                    <ul>
                      {related.map(({ doc, sharedTags }) => (
                        <NodeListRow
                          key={doc.id}
                          doc={doc}
                          hint={sharedTags.map((tag) => tag.name).join(' · ')}
                          onClick={() => inspect(doc.id, true)}
                        />
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <h3
                    ref={listHeading}
                    tabIndex={-1}
                    className="min-w-0 break-words text-[15px] font-semibold text-ink focus:outline-none"
                  >
                    {selectedTag ? selectedTag.label : '节点列表'}
                  </h3>
                  <span className="shrink-0 text-xs tabular-nums text-ink-muted" aria-live="polite">
                    {(selectedTag ? matchingTagDocs : matchingDocs).length} 篇
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  {selectedTag ? '带有该标签的可见文档。' : '选择页面查看路径、核验状态与关联知识。'}
                </p>
                {(selectedTag ? matchingTagDocs : matchingDocs).length > 0 ? (
                  <ul className="mt-2 border-t border-line">
                    {(selectedTag ? matchingTagDocs : matchingDocs).slice(0, listLimit).map((doc) => (
                      <NodeListRow
                        key={doc.id}
                        doc={doc}
                        hint={
                          kbStore
                            .getBreadcrumbTrail(doc.id)
                            .slice(0, -1)
                            .map((part) => part.title)
                            .join(' / ') || '空间根目录'
                        }
                        onClick={() => inspect(doc.id, true)}
                      />
                    ))}
                  </ul>
                ) : (
                  <p role="status" className="mt-2 border-t border-line pt-3 text-[13px] text-ink-muted">
                    {hasFilter ? '没有符合筛选条件的页面。' : '没有可展示的页面。'}
                  </p>
                )}
                {(selectedTag ? matchingTagDocs : matchingDocs).length > listLimit && (
                  <Button
                    variant="outline"
                    className="mt-2"
                    onClick={() => setListLimit((value) => value + LIST_PAGE_SIZE)}
                  >
                    显示更多
                  </Button>
                )}
              </>
            )}
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}
