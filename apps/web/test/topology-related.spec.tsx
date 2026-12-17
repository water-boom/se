import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UserRole } from '@syncnote/shared';
import {
  buildTopologyGraph,
  collectHighlightedGraphSet,
  findRelatedDocsByTags,
  matchesTopologyFilter,
} from '../src/components/Topology/topologyGraph';
import { RelatedTagDocs } from '../src/components/Editor/RelatedTagDocs';
import { WorkspaceDashboard } from '../src/components/Dashboard/WorkspaceDashboard';
import { TooltipProvider } from '../src/components/ui';
import { kbStore, ExtendedDocNode, TagItem } from '../src/services/knowledgeBaseStore';

afterEach(() => {
  vi.restoreAllMocks();
});

const TAGS: TagItem[] = [
  { id: 'tag-arch', name: '架构规范', color: '#2563eb' },
  { id: 'tag-sec', name: '安全基线', color: '#dc2626' },
];

const LEAF_API: ExtendedDocNode = {
  id: 'doc-api',
  parentId: 'doc-root-1',
  workspaceId: 'ws-1',
  title: 'REST API 契约',
  treePath: '/doc-root-1/doc-api',
  rank: 'h00000',
  isRestricted: false,
  isLocked: true,
  lockedBy: 'u-1',
  tags: ['tag-arch', 'tag-sec'],
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-12-08T00:00:00.000Z',
};

const LEAF_AUTH: ExtendedDocNode = {
  id: 'doc-auth',
  parentId: 'doc-root-2',
  workspaceId: 'ws-1',
  title: '权限守卫实现',
  treePath: '/doc-root-2/doc-auth',
  rank: 'h00000',
  isRestricted: true,
  isLocked: false,
  lockedBy: null,
  tags: ['tag-arch', 'tag-sec'],
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-10T00:00:00.000Z',
};

const LEAF_OPS: ExtendedDocNode = {
  id: 'doc-ops',
  parentId: 'doc-root-2',
  workspaceId: 'ws-1',
  title: '值班手册',
  treePath: '/doc-root-2/doc-ops',
  rank: 'i00000',
  isRestricted: false,
  isLocked: false,
  lockedBy: null,
  tags: ['tag-arch'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-09T00:00:00.000Z',
};

const ROOTS: ExtendedDocNode[] = [
  {
    id: 'doc-root-1',
    parentId: null,
    workspaceId: 'ws-1',
    title: '研发架构手册',
    treePath: '/doc-root-1',
    rank: 'h00000',
    isRestricted: false,
    isLocked: true,
    lockedBy: 'u-1',
    tags: ['tag-arch'],
    children: [LEAF_API],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-12-08T00:00:00.000Z',
  },
  {
    id: 'doc-root-2',
    parentId: null,
    workspaceId: 'ws-1',
    title: '安全与运维中心',
    treePath: '/doc-root-2',
    rank: 'i00000',
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    tags: [],
    children: [LEAF_AUTH, LEAF_OPS],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
];

const ALL_DOCS: ExtendedDocNode[] = [ROOTS[0], LEAF_API, ROOTS[1], LEAF_AUTH, LEAF_OPS];

describe('Workspace Knowledge Topology & Cross-Directory Tag Relations', () => {
  it('builds radial hierarchy graph and traces full ancestor lineage', () => {
    const graph = buildTopologyGraph({
      mode: 'hierarchy',
      workspaceName: '平台工程部',
      rootDocs: ROOTS,
      allDocs: ALL_DOCS,
      tags: TAGS,
    });

    expect(graph.nodes.find((n) => n.id === 'ws-root')?.label).toBe('平台工程部');
    expect(graph.stats.docCount).toBe(5);
    expect(graph.stats.lockedCount).toBe(2);
    expect(graph.edges.some((e) => e.sourceId === 'doc-root-1' && e.targetId === 'doc-api')).toBe(true);

    for (const node of graph.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }

    const highlighted = collectHighlightedGraphSet(graph, 'doc-api');
    expect(highlighted.nodeIds.has('doc-api')).toBe(true);
    expect(highlighted.nodeIds.has('doc-root-1')).toBe(true);
    expect(highlighted.nodeIds.has('ws-root')).toBe(true);
    expect(highlighted.nodeIds.has('doc-ops')).toBe(false);
  });

  it('builds tag cluster graph connecting cross-directory documents and supports governance filters', () => {
    const graph = buildTopologyGraph({
      mode: 'tagCluster',
      workspaceName: '平台工程部',
      rootDocs: ROOTS,
      allDocs: ALL_DOCS,
      tags: TAGS,
    });

    expect(graph.nodes.some((n) => n.id === 'tag:tag-arch')).toBe(true);
    expect(graph.nodes.some((n) => n.id === 'tag:tag-sec')).toBe(true);
    expect(graph.nodes.some((n) => n.id === 'tag:__untagged__')).toBe(true);
    expect(graph.edges.some((e) => e.sourceId === 'tag:tag-sec' && e.targetId === 'doc-api')).toBe(true);
    expect(graph.edges.some((e) => e.sourceId === 'tag:tag-sec' && e.targetId === 'doc-auth')).toBe(true);

    expect(matchesTopologyFilter(LEAF_API, 'locked', '', '')).toBe(true);
    expect(matchesTopologyFilter(LEAF_AUTH, 'restricted', '', '')).toBe(true);
    expect(matchesTopologyFilter(LEAF_AUTH, 'locked', '', '')).toBe(false);
    expect(matchesTopologyFilter(LEAF_API, 'all', 'tag-sec', '契约')).toBe(true);
  });

  it('ranks cross-directory related docs by shared tags and renders RelatedTagDocs & Dashboard launcher', () => {
    const related = findRelatedDocsByTags('doc-api', ALL_DOCS, TAGS, 4);
    expect(related.map((r) => r.doc.id)).toEqual(['doc-auth', 'doc-root-1', 'doc-ops']);
    expect(related[0].parentTitle).toBe('安全与运维中心');

    vi.spyOn(kbStore, 'getAllDocs').mockReturnValue(ALL_DOCS);
    vi.spyOn(kbStore, 'getTree').mockReturnValue(ROOTS);
    vi.spyOn(kbStore, 'getTags').mockReturnValue(TAGS);
    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue({
      id: 'ws-1',
      name: '平台工程部',
      slug: 'plat',
      icon: null,
      role: UserRole.OWNER,
      ownerId: 'u-1',
      createdAt: '2026-10-01T00:00:00.000Z',
    });

    const relatedHtml = renderToStaticMarkup(
      <RelatedTagDocs docId="doc-api" onSelectDoc={() => {}} onOpenTopology={() => {}} />,
    );
    expect(relatedHtml).toContain('同专题关联知识');
    expect(relatedHtml).toContain('权限守卫实现');
    expect(relatedHtml).toContain('在图谱中查看关联');

    const emptyRelatedHtml = renderToStaticMarkup(
      <RelatedTagDocs docId="doc-root-2" onSelectDoc={() => {}} />,
    );
    expect(emptyRelatedHtml).toBe('');

    const dashHtml = renderToStaticMarkup(
      <TooltipProvider>
        <WorkspaceDashboard
          onSelectDoc={() => {}}
          onOpenTopology={() => {}}
          onOpenSettings={() => {}}
        />
      </TooltipProvider>,
    );
    expect(dashHtml).toContain('aria-label="知识图谱"');
    expect(dashHtml).toContain('打开当前空间的知识图谱');
  });
});
