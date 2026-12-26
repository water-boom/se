import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ExtendedDocNode, TagItem } from '../src/services/knowledgeBaseStore';
import {
  countVisibleDocsByTag,
  DirectoryTagFilterPopover,
  partitionDirectoryTags,
} from '../src/components/Sidebar/DirectoryTagFilterPopover';
import { projectDirectoryTagMatches } from '../src/components/Tree/DirectoryTree';

const makeTag = (id: string, name: string, color = '#b8422c'): TagItem => ({ id, name, color });

const makeDoc = (
  id: string,
  tags: string[] = [],
  children: ExtendedDocNode[] = [],
): ExtendedDocNode =>
  ({
    id,
    title: id,
    workspaceId: 'ws-1',
    parentId: null,
    treePath: `/${id}/`,
    rank: 'h00000',
    isLocked: false,
    isRestricted: false,
    lockedBy: null,
    createdAt: '2026-12-24T00:00:00.000Z',
    updatedAt: '2026-12-24T00:00:00.000Z',
    tags,
    children,
  }) as ExtendedDocNode;

describe('DirectoryTagFilterPopover', () => {
  it('counts visible docs per tag recursively and deduplicates repeated docs/tags', () => {
    const child = makeDoc('doc-2', ['t1', 't2']);
    const dupChild = makeDoc('doc-2', ['t1', 't2']);
    const root = makeDoc('doc-1', ['t1', 't1'], [child, dupChild]);
    const other = makeDoc('doc-3', []);

    const { totalDocs, counts } = countVisibleDocsByTag([root, other]);
    expect(totalDocs).toBe(3);
    expect(counts.get('t1')).toBe(2);
    expect(counts.get('t2')).toBe(1);
    expect(counts.get('t3')).toBeUndefined();
  });

  it('partitions top 8 used tags into primary and keeps active low-frequency or unused tag visible', () => {
    const tags = Array.from({ length: 11 }, (_, idx) => makeTag(`t${idx + 1}`, `标签${String(idx + 1).padStart(2, '0')}`));
    const counts = new Map<string, number>([
      ['t1', 5],
      ['t2', 4],
      ['t3', 4],
      ['t4', 3],
      ['t5', 3],
      ['t6', 2],
      ['t7', 2],
      ['t8', 1],
      ['t9', 1],
    ]);

    const defaultSplit = partitionDirectoryTags(tags, counts, undefined, 8);
    expect(defaultSplit.primary).toHaveLength(8);
    expect(defaultSplit.primary[0].tag.id).toBe('t1');
    expect(defaultSplit.secondary.map((x) => x.tag.id)).toEqual(['t9', 't10', 't11']);
    expect(defaultSplit.unusedCount).toBe(2);

    const activeUnusedSplit = partitionDirectoryTags(tags, counts, 't11', 8);
    expect(activeUnusedSplit.primary.some((x) => x.tag.id === 't11')).toBe(true);
    expect(activeUnusedSplit.secondary.map((x) => x.tag.id)).toEqual(['t9', 't10']);
    expect(activeUnusedSplit.unusedCount).toBe(1);
  });

  it('keeps trigger aria attributes and active filter semantics intact on SSR render', () => {
    const tags = [makeTag('t1', '可靠传输')];
    const idleHtml = renderToStaticMarkup(
      <DirectoryTagFilterPopover
        tags={tags}
        treeData={[makeDoc('doc-1', ['t1'])]}
        selectedTagFilter=""
        activeFilterNoticeId="active-filter-notice"
        onSelectTagFilter={() => {}}
      />,
    );
    expect(idleHtml).toContain('aria-label="按标签筛选"');
    expect(idleHtml).toContain('title="按标签筛选"');
    expect(idleHtml).not.toContain('aria-describedby="active-filter-notice"');

    const activeHtml = renderToStaticMarkup(
      <DirectoryTagFilterPopover
        tags={tags}
        treeData={[makeDoc('doc-1', ['t1'])]}
        selectedTagFilter="t1"
        activeFilterNoticeId="active-filter-notice"
        onSelectTagFilter={() => {}}
      />,
    );
    expect(activeHtml).toContain('aria-describedby="active-filter-notice"');
    expect(activeHtml).toContain('title="已筛选：可靠传输"');
    expect(activeHtml).toContain('已筛选');
  });

  it('supports multi-tag intersection (all) and union (any) matching with backward-compatible single string', () => {
    const docs = [
      makeDoc('a', ['t1', 't2']),
      makeDoc('b', ['t1']),
      makeDoc('c', ['t2', 't3']),
      makeDoc('d', []),
    ];

    expect(projectDirectoryTagMatches(docs, 't1').map((d) => d.id)).toEqual(['a', 'b']);
    expect(projectDirectoryTagMatches(docs, ['t1', 't2'], 'all').map((d) => d.id)).toEqual(['a']);
    expect(projectDirectoryTagMatches(docs, ['t1', 't2'], 'any').map((d) => d.id)).toEqual(['a', 'b', 'c']);
    expect(projectDirectoryTagMatches(docs, []).map((d) => d.id)).toEqual([]);
  });

  it('keeps multiple active low-frequency or unused tags visible in primary and renders multi-select badge', () => {
    const tags = Array.from({ length: 11 }, (_, idx) =>
      makeTag(`t${idx + 1}`, `标签${String(idx + 1).padStart(2, '0')}`),
    );
    const counts = new Map<string, number>([
      ['t1', 5],
      ['t2', 4],
      ['t3', 4],
      ['t4', 3],
      ['t5', 3],
      ['t6', 2],
      ['t7', 2],
      ['t8', 1],
      ['t9', 1],
    ]);

    const split = partitionDirectoryTags(tags, counts, ['t9', 't11'], 8);
    expect(split.primary.some((x) => x.tag.id === 't9')).toBe(true);
    expect(split.primary.some((x) => x.tag.id === 't11')).toBe(true);
    expect(split.secondary.map((x) => x.tag.id)).toEqual(['t10']);

    const multiHtml = renderToStaticMarkup(
      <DirectoryTagFilterPopover
        tags={tags}
        treeData={[makeDoc('doc-1', ['t1', 't9'])]}
        selectedTagFilter={['t1', 't9']}
        matchMode="all"
        activeFilterNoticeId="active-filter-notice"
        onChangeTagFilters={() => {}}
        onChangeMatchMode={() => {}}
      />,
    );
    expect(multiHtml).toContain('aria-describedby="active-filter-notice"');
    expect(multiHtml).toContain('title="已筛选 2 个标签：标签01、标签09"');
    expect(multiHtml).toContain('>2</span>');
    expect(multiHtml).toContain('已筛选 2 个标签');
  });
});
