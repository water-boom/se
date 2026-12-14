import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Compass,
  FolderTree,
  Lock,
  Maximize2,
  Minus,
  Network,
  Plus,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Tag as TagIcon,
  X,
} from 'lucide-react';
import { kbStore, ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { DocEmblemIcon } from '../Editor/emblems';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Kbd,
  ScrollArea,
  Tabs,
  TabsList,
  TabsTrigger,
} from '../ui';
import { STALE_DOC_DAYS, isDocStale } from '../Dashboard/dashboardInsights';
import {
  TopologyFilterMode,
  TopologyLayoutMode,
  TopologyNode,
  buildTopologyGraph,
  collectHighlightedGraphSet,
  findRelatedDocsByTags,
  matchesTopologyFilter,
} from './topologyGraph';

export interface KnowledgeTopologyModalProps {
  isOpen: boolean;
  initialFocusDocId?: string;
  onClose: () => void;
  onSelectDoc: (docId: string) => void;
  onOpenShare?: (docId: string) => void;
}

function buildCurvedEdgePath(
  source: TopologyNode,
  target: TopologyNode,
  centerX: number,
  centerY: number,
): string {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) {
    return `M ${source.x.toFixed(1)} ${source.y.toFixed(1)} L ${target.x.toFixed(1)} ${target.y.toFixed(1)}`;
  }

  const ux = dx / dist;
  const uy = dy / dist;
  const desiredStartTrim = source.radius + 4;
  const desiredEndTrim = target.radius + 4;
  const totalTrim = desiredStartTrim + desiredEndTrim;
  const scale = totalTrim >= dist ? (dist * 0.85) / totalTrim : 1;

  const sx = source.x + ux * desiredStartTrim * scale;
  const sy = source.y + uy * desiredStartTrim * scale;
  const tx = target.x - ux * desiredEndTrim * scale;
  const ty = target.y - uy * desiredEndTrim * scale;

  const midX = (sx + tx) / 2;
  const midY = (sy + ty) / 2;
  // Pull control point softly toward canvas center for organic radial curvature
  const ctrlX = midX * 0.86 + centerX * 0.14;
  const ctrlY = midY * 0.86 + centerY * 0.14;
  return `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`;
}

export const KnowledgeTopologyModal: React.FC<KnowledgeTopologyModalProps> = ({
  isOpen,
  initialFocusDocId,
  onClose,
  onSelectDoc,
  onOpenShare,
}) => {
  const [layoutMode, setLayoutMode] = useState<TopologyLayoutMode>('hierarchy');
  const [filterMode, setFilterMode] = useState<TopologyFilterMode>('all');
  const [selectedTagId, setSelectedTagId] = useState<string>('');
  const [query, setQuery] = useState('');
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const [allDocs, setAllDocs] = useState<ExtendedDocNode[]>(() => [...kbStore.getAllDocs()]);
  const [rootDocs, setRootDocs] = useState<ExtendedDocNode[]>(() => [...kbStore.getTree()]);
  const [tags, setTags] = useState<TagItem[]>(() => [...kbStore.getTags()]);
  const activeWorkspace = kbStore.getActiveWorkspace();

  const searchInputId = useId();
  const dragOriginRef = useRef<{
    clientX: number;
    clientY: number;
    panX: number;
    panY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const sync = () => {
      setAllDocs([...kbStore.getAllDocs()]);
      setRootDocs([...kbStore.getTree()]);
      setTags([...kbStore.getTags()]);
    };
    sync();
    const unsub = kbStore.subscribe(sync);
    setSelectedNodeId(initialFocusDocId || null);
    setHoveredNodeId(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unsub();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, initialFocusDocId, onClose]);

  const graph = useMemo(
    () =>
      buildTopologyGraph({
        mode: layoutMode,
        workspaceName: activeWorkspace?.name || '团队知识库',
        rootDocs,
        allDocs,
        tags,
      }),
    [layoutMode, activeWorkspace?.name, rootDocs, allDocs, tags],
  );

  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  const hasActiveFilter =
    filterMode !== 'all' || Boolean(selectedTagId) || query.trim().length > 0;

  const matchingDocIds = useMemo(() => {
    const matched = new Set<string>();
    for (const doc of allDocs) {
      if (matchesTopologyFilter(doc, filterMode, selectedTagId, query)) {
        matched.add(doc.id);
      }
    }
    return matched;
  }, [allDocs, filterMode, selectedTagId, query]);

  const focusNodeId = hoveredNodeId || selectedNodeId;
  const highlighted = useMemo(
    () => collectHighlightedGraphSet(graph, focusNodeId),
    [graph, focusNodeId],
  );

  const inspectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) || null : null;
  const inspectedDoc = inspectedNode?.doc || null;

  const inspectedBreadcrumbs = useMemo(() => {
    if (!inspectedDoc) return [];
    return kbStore.getBreadcrumbTrail(inspectedDoc.id);
  }, [inspectedDoc]);

  const relatedDocs = useMemo(() => {
    if (!inspectedDoc) return [];
    return findRelatedDocsByTags(inspectedDoc.id, allDocs, tags, 4);
  }, [inspectedDoc, allDocs, tags]);

  const inspectedTagDocs = useMemo(() => {
    if (inspectedNode?.kind !== 'tag') return [];
    if (inspectedNode.id === 'tag:__untagged__') {
      return allDocs.filter((d) => !d.tags || d.tags.length === 0);
    }
    const targetTagId = inspectedNode.tag?.id;
    if (!targetTagId) return [];
    return allDocs.filter((d) => (d.tags || []).includes(targetTagId));
  }, [inspectedNode, allDocs]);

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleZoomBy = (delta: number) => {
    setZoom((prev) => Math.min(2.2, Math.max(0.45, Number((prev + delta).toFixed(2)))));
  };

  const handleCanvasWheel = (event: React.WheelEvent<SVGSVGElement>) => {
    event.preventDefault();
    const step = event.deltaY < 0 ? 0.12 : -0.12;
    handleZoomBy(step);
  };

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    dragOriginRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      panX: pan.x,
      panY: pan.y,
      moved: false,
    };
    setIsDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const origin = dragOriginRef.current;
    if (!origin) return;
    const dx = event.clientX - origin.clientX;
    const dy = event.clientY - origin.clientY;
    if (!origin.moved && Math.hypot(dx, dy) > 4) {
      origin.moved = true;
    }
    if (origin.moved) {
      setPan({ x: origin.panX + dx, y: origin.panY + dy });
    }
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    const origin = dragOriginRef.current;
    dragOriginRef.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (origin && !origin.moved && event.target === event.currentTarget) {
      setSelectedNodeId(null);
    }
  };

  const handleNodeActivate = (node: TopologyNode, shouldNavigate = false) => {
    if (dragOriginRef.current?.moved) return;
    setSelectedNodeId(node.id);
    if (shouldNavigate && node.doc) {
      onSelectDoc(node.doc.id);
      onClose();
    }
  };

  const authorityRatio =
    graph.stats.docCount > 0
      ? Math.round((graph.stats.lockedCount / graph.stats.docCount) * 100)
      : 0;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="flex h-[88vh] w-[95vw] max-w-[1260px] flex-col gap-0 overflow-hidden p-0">
        {/* Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-sidebar px-5 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent-border bg-accent-soft text-accent">
              <Network size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="truncate text-sm font-semibold text-ink">
                {activeWorkspace?.name || '团队空间'} · 知识拓扑与专题图谱
              </DialogTitle>
              <DialogDescription className="truncate text-[11.5px] text-ink-muted">
                支持层级架构树与跨目录标签网络双视图，拖拽平移、滚轮缩放或点击任意节点直达页面
              </DialogDescription>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Tabs
              value={layoutMode}
              onValueChange={(value) => setLayoutMode(value as TopologyLayoutMode)}
            >
              <TabsList className="h-8 border-b-0 bg-surface p-0.5 rounded-lg border border-line">
                <TabsTrigger value="hierarchy" className="h-7 rounded-md px-2.5 text-xs gap-1.5">
                  <FolderTree size={12.5} aria-hidden="true" />
                  <span>层级架构树谱</span>
                </TabsTrigger>
                <TabsTrigger value="tagCluster" className="h-7 rounded-md px-2.5 text-xs gap-1.5">
                  <TagIcon size={12.5} aria-hidden="true" />
                  <span>标签专题网络</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex items-center gap-1.5 border-l border-line pl-2.5">
              <Kbd className="hidden sm:inline-flex">ESC</Kbd>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onClose}
                aria-label="关闭知识拓扑图谱"
                title="关闭知识拓扑图谱 (ESC)"
                className="h-7 w-7 border border-line bg-surface text-ink-muted hover:border-line-strong hover:bg-hover hover:text-ink"
              >
                <X size={15} strokeWidth={2.2} />
              </Button>
            </div>
          </div>
        </header>

        {/* Filter & Search Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line bg-surface px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-48 sm:w-56">
              <label htmlFor={searchInputId} className="sr-only">
                在图谱中检索文档标题
              </label>
              <Search
                size={13}
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-subtle"
              />
              <input
                id={searchInputId}
                type="search"
                autoCorrect="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="定位页面节点…"
                className="nt-input h-7 w-full py-1 pl-7 pr-2 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="图谱状态筛选">
              {[
                { key: 'all', label: `全部 (${graph.stats.docCount})` },
                { key: 'locked', label: `已定稿 (${graph.stats.lockedCount})` },
                { key: 'stale', label: `待复核 (${graph.stats.staleCount})` },
                { key: 'restricted', label: '受限页面' },
              ].map((item) => {
                const active = filterMode === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilterMode(item.key as TopologyFilterMode)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-accent-border bg-accent-soft text-accent'
                        : 'border-line bg-canvas text-ink-muted hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}

              {tags.slice(0, 5).map((tag) => {
                const active = selectedTagId === tag.id;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedTagId(active ? '' : tag.id)}
                    className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors md:inline-flex ${
                      active
                        ? 'border-accent-border bg-accent-soft text-accent'
                        : 'border-line bg-canvas text-ink-muted hover:text-ink'
                    }`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                    <span>{tag.name}</span>
                  </button>
                );
              })}

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterMode('all');
                    setSelectedTagId('');
                    setQuery('');
                  }}
                  className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] text-ink-subtle hover:bg-hover hover:text-ink"
                >
                  <X size={11} aria-hidden="true" />
                  <span>清空</span>
                </button>
              )}
            </div>
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1.5" role="group" aria-label="图谱缩放控制">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="缩小图谱"
              title="缩小图谱 (-)"
              onClick={() => handleZoomBy(-0.18)}
              className="h-7 w-7 border-line-strong bg-canvas p-0 text-ink hover:bg-hover"
            >
              <Minus size={14} strokeWidth={2.2} aria-hidden="true" />
            </Button>
            <span
              className="min-w-[46px] rounded border border-line bg-canvas px-1.5 py-0.5 text-center font-mono-tabular text-[11px] font-medium text-ink-muted"
              title="当前缩放比例"
            >
              {Math.round(zoom * 100)}%
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="放大图谱"
              title="放大图谱 (+)"
              onClick={() => handleZoomBy(0.18)}
              className="h-7 w-7 border-line-strong bg-canvas p-0 text-ink hover:bg-hover"
            >
              <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="重置视图"
              title="重置视图与缩放 (100%)"
              onClick={handleResetView}
              className="h-7 gap-1 border-line-strong bg-canvas px-2 text-[11px] font-medium text-ink hover:bg-hover"
            >
              <Maximize2 size={12.5} strokeWidth={2.2} aria-hidden="true" />
              <span>重置视图</span>
            </Button>
          </div>
        </div>

        {/* Main Graph Canvas + Right Inspector */}
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* Interactive SVG Viewport */}
          <div className="relative min-h-[300px] flex-1 overflow-hidden bg-canvas">
            <svg
              role="img"
              aria-label="团队知识库空间拓扑图"
              viewBox={`0 0 ${graph.width} ${graph.height}`}
              onWheel={handleCanvasWheel}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ touchAction: 'none' }}
              className={`h-full w-full select-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
            >
              <defs>
                <pattern
                  id="nt-topology-dot-grid"
                  width="26"
                  height="26"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="1.5" cy="1.5" r="1" fill="var(--nt-line)" opacity="0.7" />
                </pattern>
              </defs>

              <rect width={graph.width} height={graph.height} fill="url(#nt-topology-dot-grid)" />

              <g
                transform={`translate(${pan.x}, ${pan.y}) translate(${graph.width / 2}, ${graph.height / 2}) scale(${zoom}) translate(${-graph.width / 2}, ${-graph.height / 2})`}
              >
                {/* Radial Reference Rings */}
                <circle
                  cx={graph.width / 2}
                  cy={graph.height / 2}
                  r={170}
                  fill="none"
                  stroke="var(--nt-line)"
                  strokeDasharray="4 6"
                  opacity="0.45"
                />
                <circle
                  cx={graph.width / 2}
                  cy={graph.height / 2}
                  r={305}
                  fill="none"
                  stroke="var(--nt-line)"
                  strokeDasharray="4 6"
                  opacity="0.35"
                />

                {/* Relationship Edges */}
                {graph.edges.map((edge) => {
                  const source = nodeMap.get(edge.sourceId);
                  const target = nodeMap.get(edge.targetId);
                  if (!source || !target) return null;

                  const isFocusEdge = focusNodeId ? highlighted.edgeIds.has(edge.id) : false;
                  const targetMatches =
                    target.kind !== 'doc' || matchingDocIds.has(target.id);
                  const dimmed =
                    (focusNodeId && !isFocusEdge) || (hasActiveFilter && !targetMatches);

                  const pathData = buildCurvedEdgePath(
                    source,
                    target,
                    graph.width / 2,
                    graph.height / 2,
                  );

                  return (
                    <path
                      key={edge.id}
                      d={pathData}
                      fill="none"
                      stroke={
                        isFocusEdge
                          ? edge.color || 'var(--nt-accent)'
                          : edge.color || 'var(--nt-line-strong)'
                      }
                      strokeWidth={isFocusEdge ? 2.2 : 1.25}
                      strokeOpacity={dimmed ? 0.28 : isFocusEdge ? 0.92 : 0.56}
                      className="transition-opacity duration-150"
                    />
                  );
                })}

                {/* Graph Nodes */}
                {graph.nodes.map((node) => {
                  const isSelected = selectedNodeId === node.id;
                  const isHovered = hoveredNodeId === node.id;
                  const isLinked = focusNodeId ? highlighted.nodeIds.has(node.id) : true;
                  const matchesFilter =
                    node.kind !== 'doc' || matchingDocIds.has(node.id);
                  const dimmed =
                    (focusNodeId && !isLinked) || (hasActiveFilter && !matchesFilter);

                  const isLocked = Boolean(node.doc?.isLocked);
                  const isRestricted = Boolean(node.doc?.isRestricted);
                  const isStale = Boolean(
                    node.doc && !node.doc.isLocked && isDocStale(node.doc.updatedAt),
                  );

                  const fillColor =
                    node.kind === 'workspace'
                      ? 'var(--nt-accent)'
                      : node.kind === 'tag'
                        ? node.color || 'var(--nt-accent)'
                        : isLocked
                          ? 'var(--nt-accent)'
                          : node.color || 'var(--nt-canvas)';

                  const strokeColor =
                    isSelected || isHovered
                      ? 'var(--nt-ink)'
                      : node.kind === 'doc' && !isLocked
                        ? node.color || 'var(--nt-line-strong)'
                        : 'var(--nt-canvas)';

                  const displayLabel =
                    node.label.length > 14 ? `${node.label.slice(0, 13)}…` : node.label;

                  return (
                    <g
                      key={node.id}
                      role="button"
                      tabIndex={0}
                      aria-label={node.label}
                      transform={`translate(${node.x}, ${node.y})`}
                      onMouseEnter={() => setHoveredNodeId(node.id)}
                      onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleNodeActivate(node, false);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        handleNodeActivate(node, true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleNodeActivate(node, e.key === 'Enter' && isSelected);
                        }
                      }}
                      className="cursor-pointer outline-none"
                    >
                      <g
                        opacity={dimmed ? 0.58 : 1}
                        className="transition-opacity duration-150"
                      >
                        {(isSelected || isHovered || isLocked) && (
                          <circle
                            r={node.radius + (isSelected ? 7 : 5)}
                            fill="none"
                            stroke={isSelected ? 'var(--nt-accent)' : node.color || 'var(--nt-accent)'}
                            strokeWidth={isSelected ? 2 : 1.2}
                            strokeDasharray={isLocked && !isSelected ? '3 2' : undefined}
                            opacity={isSelected ? 0.95 : 0.65}
                          />
                        )}

                        <circle
                          r={node.radius}
                          fill={fillColor}
                          stroke={strokeColor}
                          strokeWidth={node.kind === 'workspace' ? 2.5 : 2}
                        />

                        {isStale && (
                          <circle
                            cx={node.radius * 0.72}
                            cy={-node.radius * 0.72}
                            r={3.5}
                            fill="#d97706"
                            stroke="var(--nt-canvas)"
                            strokeWidth={1.2}
                          />
                        )}

                        {isRestricted && (
                          <circle
                            cx={-node.radius * 0.72}
                            cy={-node.radius * 0.72}
                            r={3.5}
                            fill="#e11d48"
                            stroke="var(--nt-canvas)"
                            strokeWidth={1.2}
                          />
                        )}
                      </g>

                      <text
                        y={node.radius + 16}
                        textAnchor="middle"
                        fontSize={node.kind === 'workspace' || node.kind === 'tag' ? 12 : 10.5}
                        fontWeight={isSelected || node.kind !== 'doc' ? 600 : 500}
                        fill="var(--nt-ink)"
                        stroke="var(--nt-canvas, #faf8f5)"
                        strokeWidth={4}
                        strokeLinejoin="round"
                        paintOrder="stroke"
                        opacity={dimmed ? 0.68 : 1}
                        className="transition-opacity duration-150"
                      >
                        {displayLabel}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>

            {/* Bottom-left HUD Legend & Summary */}
            <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface/90 px-3 py-1.5 text-[11px] text-ink-muted shadow-ambient backdrop-blur-sm">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-accent ring-2 ring-accent-soft" />
                <span>定稿权威 ({authorityRatio}%)</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-600" />
                <span>待复核 &gt;{STALE_DOC_DAYS}天</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-rose-600" />
                <span>受限白名单</span>
              </span>
              <span className="hidden font-mono-tabular text-ink-subtle sm:inline">
                · {graph.stats.docCount} 节点 / {graph.stats.edgeCount} 连线
              </span>
            </div>
          </div>

          {/* Right Node Inspector Rail */}
          <aside
            aria-label="图谱节点详情检查器"
            className="flex w-full shrink-0 flex-col border-t border-line bg-sidebar lg:w-[320px] lg:border-l lg:border-t-0"
          >
            <ScrollArea className="flex-1 min-h-0">
              <div className="p-4 space-y-4">
                {inspectedDoc ? (
                  <>
                    <div className="space-y-2">
                      <div className="flex items-start gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink">
                          <DocEmblemIcon icon={inspectedDoc.icon} size={17} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-semibold leading-snug text-ink">
                            {inspectedDoc.title || '无标题知识页'}
                          </h3>
                          <p className="mt-0.5 truncate text-[11px] text-ink-subtle">
                            {inspectedBreadcrumbs.map((b) => b.title).join(' / ') || '空间根目录'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {inspectedDoc.isLocked ? (
                          <Badge variant="accent" className="gap-1 text-[10.5px]">
                            <ShieldCheck size={10.5} />
                            <span>已定稿基准</span>
                          </Badge>
                        ) : (
                          <Badge variant="neutral" className="text-[10.5px]">
                            协作演进中
                          </Badge>
                        )}
                        {inspectedDoc.isRestricted && (
                          <Badge variant="danger" className="gap-1 text-[10.5px]">
                            <ShieldAlert size={10.5} />
                            <span>受限白名单</span>
                          </Badge>
                        )}
                        {!inspectedDoc.isLocked && isDocStale(inspectedDoc.updatedAt) && (
                          <Badge variant="wip" className="gap-1 text-[10.5px]">
                            <AlertCircle size={10.5} />
                            <span>待复核 (&gt;{STALE_DOC_DAYS}天)</span>
                          </Badge>
                        )}
                      </div>
                    </div>

                    {/* Node Metadata */}
                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-surface p-2.5 text-xs">
                      <div>
                        <div className="text-[10.5px] text-ink-subtle">下级子页面</div>
                        <div className="mt-0.5 font-mono-tabular font-semibold text-ink">
                          {inspectedDoc.children?.length || 0} 篇
                        </div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-ink-subtle">最近更新</div>
                        <div className="mt-0.5 font-mono-tabular font-semibold text-ink">
                          {inspectedDoc.updatedAt
                            ? new Date(inspectedDoc.updatedAt).toLocaleDateString('zh-CN')
                            : '刚刚'}
                        </div>
                      </div>
                    </div>

                    {/* Tags */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-ink-subtle">所属专题标签</div>
                      {inspectedDoc.tags && inspectedDoc.tags.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {inspectedDoc.tags.map((tid) => {
                            const tag = tagMap.get(tid);
                            if (!tag) return null;
                            return (
                              <button
                                key={tid}
                                type="button"
                                onClick={() => {
                                  setLayoutMode('tagCluster');
                                  setSelectedNodeId(`tag:${tid}`);
                                }}
                                className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] text-ink hover:border-accent-border"
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: tag.color }}
                                />
                                <span>{tag.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-ink-subtle">暂无专题标签</p>
                      )}
                    </div>

                    {/* Shared-Tag Related Siblings */}
                    {relatedDocs.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium text-ink-subtle">
                          跨目录同专题关联 ({relatedDocs.length})
                        </div>
                        <div className="space-y-1.5">
                          {relatedDocs.map((rel) => (
                            <button
                              key={rel.doc.id}
                              type="button"
                              onClick={() => setSelectedNodeId(rel.doc.id)}
                              className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-left text-xs transition-colors hover:border-accent-border hover:bg-hover"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1 font-medium text-ink">
                                  <span className="truncate">{rel.doc.title}</span>
                                  {rel.doc.isLocked && (
                                    <Lock size={10} className="shrink-0 text-accent" />
                                  )}
                                </div>
                                <div className="truncate text-[10.5px] text-ink-subtle">
                                  {rel.sharedTags.map((t) => `#${t.name}`).join(' · ')}
                                </div>
                              </div>
                              <ArrowUpRight size={13} className="shrink-0 text-ink-subtle" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Direct Actions */}
                    <div className="space-y-2 border-t border-line pt-3">
                      <Button
                        type="button"
                        variant="default"
                        className="w-full gap-1.5"
                        onClick={() => {
                          onSelectDoc(inspectedDoc.id);
                          onClose();
                        }}
                      >
                        <ArrowUpRight size={14} />
                        <span>打开文档阅读与编辑</span>
                      </Button>
                      {onOpenShare && (
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full gap-1.5"
                          onClick={() => {
                            onOpenShare(inspectedDoc.id);
                            onClose();
                          }}
                        >
                          <Share2 size={13.5} />
                          <span>外链分享与权限白名单</span>
                        </Button>
                      )}
                    </div>
                  </>
                ) : inspectedNode?.kind === 'tag' ? (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3.5 w-3.5 rounded-full shrink-0"
                        style={{ backgroundColor: inspectedNode.color || 'var(--nt-accent)' }}
                      />
                      <h3 className="text-sm font-semibold text-ink">{inspectedNode.label}</h3>
                      <Badge variant="neutral" className="font-mono-tabular">
                        {inspectedTagDocs.length} 篇
                      </Badge>
                    </div>
                    <p className="text-xs text-ink-muted">
                      该专题标签横向串联了以下知识页面（跨目录聚合）：
                    </p>
                    <div className="space-y-1.5">
                      {inspectedTagDocs.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedNodeId(item.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-left text-xs hover:border-accent-border hover:bg-hover"
                        >
                          <span className="truncate font-medium text-ink">{item.title}</span>
                          {item.isLocked && <Lock size={10.5} className="shrink-0 text-accent" />}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                      <Compass size={14} className="text-accent" />
                      <span>空间全景概览</span>
                    </div>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      单击图谱中的任意文档或标签节点查看完整路径、定稿治理状态与跨目录关联推荐；双击节点直接打开页面。
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg border border-line bg-surface p-2.5">
                        <div className="text-[10.5px] text-ink-subtle">知识页面</div>
                        <div className="mt-0.5 font-mono-tabular text-base font-semibold text-ink">
                          {graph.stats.docCount} 篇
                        </div>
                      </div>
                      <div className="rounded-lg border border-line bg-surface p-2.5">
                        <div className="text-[10.5px] text-ink-subtle">定稿占比</div>
                        <div className="mt-0.5 font-mono-tabular text-base font-semibold text-accent">
                          {authorityRatio}%
                        </div>
                      </div>
                    </div>
                    {allDocs.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium text-ink-subtle">一级知识专栏</div>
                        <div className="space-y-1">
                          {rootDocs.slice(0, 6).map((root) => (
                            <button
                              key={root.id}
                              type="button"
                              onClick={() => setSelectedNodeId(root.id)}
                              className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-left text-xs hover:border-accent-border hover:bg-hover"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <DocEmblemIcon icon={root.icon} size={13} className="shrink-0" />
                                <span className="truncate font-medium text-ink">{root.title}</span>
                              </span>
                              <span className="font-mono-tabular text-[10.5px] text-ink-subtle shrink-0">
                                {root.children?.length || 0} 子页
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </ScrollArea>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
};
