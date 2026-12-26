import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Filter, Search, X } from 'lucide-react';
import type { ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { cn } from '../../lib/utils';
import { projectDirectoryTagMatches, type TagFilterMode } from '../Tree/DirectoryTree';
import { Popover, PopoverContent, PopoverTrigger, Button } from '../ui';

export interface TagWithCount {
  tag: TagItem;
  count: number;
}

export interface DirectoryTagPartitions {
  primary: TagWithCount[];
  secondary: TagWithCount[];
  unusedCount: number;
}

function normalizeTagIds(value: string | readonly string[]): string[] {
  const raw = typeof value === 'string' ? (value ? [value] : []) : value;
  return [...new Set(raw.filter(Boolean))];
}

/**
 * Recursively counts visible documents per tag across the directory tree,
 * deduplicating both document nodes and repeated tag ids on the same document.
 */
export function countVisibleDocsByTag(treeData: readonly ExtendedDocNode[]): {
  totalDocs: number;
  counts: Map<string, number>;
  flatDocs: ExtendedDocNode[];
} {
  const seenDocs = new Set<string>();
  const flatDocs: ExtendedDocNode[] = [];
  const counts = new Map<string, number>();

  const walk = (nodes: readonly ExtendedDocNode[]) => {
    for (const node of nodes) {
      if (!seenDocs.has(node.id)) {
        seenDocs.add(node.id);
        flatDocs.push(node);
        if (Array.isArray(node.tags) && node.tags.length > 0) {
          const uniqueTags = new Set(node.tags);
          for (const tagId of uniqueTags) {
            counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
          }
        }
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };

  walk(treeData);
  return { totalDocs: seenDocs.size, counts, flatDocs };
}

/**
 * Ranks tags by descending document count (tie-broken by zh-CN name) and splits
 * them into a high-frequency primary grid and a collapsible secondary section.
 * Keeps all currently active tags visible in primary even if low-frequency or unused.
 */
export function partitionDirectoryTags(
  tags: readonly TagItem[],
  counts: ReadonlyMap<string, number>,
  activeTagIds?: string | readonly string[],
  primaryLimit = 8,
): DirectoryTagPartitions {
  const sorted: TagWithCount[] = tags
    .map((tag) => ({ tag, count: counts.get(tag.id) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.tag.name.localeCompare(b.tag.name, 'zh-CN'));

  const limit = Math.max(0, primaryLimit);
  const used = sorted.filter((item) => item.count > 0);
  const primary: TagWithCount[] = used.slice(0, limit);
  const primaryIds = new Set(primary.map((item) => item.tag.id));

  if (activeTagIds) {
    const activeSet = new Set(normalizeTagIds(activeTagIds));
    for (const item of sorted) {
      if (activeSet.has(item.tag.id) && !primaryIds.has(item.tag.id)) {
        primary.push(item);
        primaryIds.add(item.tag.id);
      }
    }
  }

  const secondary = sorted.filter((item) => !primaryIds.has(item.tag.id));
  const unusedCount = secondary.reduce((sum, item) => sum + (item.count === 0 ? 1 : 0), 0);
  return { primary, secondary, unusedCount };
}

export interface DirectoryTagFilterPopoverProps {
  tags: readonly TagItem[];
  treeData: readonly ExtendedDocNode[];
  selectedTagFilter: string | readonly string[];
  activeFilterNoticeId: string;
  triggerRef?: React.RefObject<HTMLButtonElement>;
  matchMode?: TagFilterMode;
  onSelectTagFilter?: (tagId: string) => void;
  onChangeTagFilters?: (tagIds: string[]) => void;
  onChangeMatchMode?: (mode: TagFilterMode) => void;
}

function TagChipButton({
  item,
  active,
  onSelect,
}: {
  item: TagWithCount;
  active: boolean;
  onSelect: () => void;
}) {
  const { tag, count } = item;
  return (
    <button
      type="button"
      onClick={onSelect}
      title={count > 0 ? `${tag.name}（${count} 篇）` : `${tag.name}（未关联文档）`}
      aria-pressed={active}
      className={cn(
        'nt-focus flex min-h-[30px] w-full min-w-0 items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[12px] transition-colors',
        active
          ? 'border-accent-border bg-accent-soft font-medium text-accent'
          : count === 0
            ? 'border-line bg-canvas/50 text-ink-subtle hover:border-line-strong hover:bg-hover hover:text-ink'
            : 'border-line bg-canvas/70 text-ink hover:border-line-strong hover:bg-hover',
      )}
    >
      <span
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: tag.color }}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 truncate">{tag.name}</span>
      {active ? (
        <Check size={12} className="shrink-0 text-accent" aria-hidden="true" />
      ) : (
        <span className="shrink-0 font-mono-tabular text-[11px] text-ink-subtle">{count}</span>
      )}
    </button>
  );
}

export const DirectoryTagFilterPopover: React.FC<DirectoryTagFilterPopoverProps> = ({
  tags,
  treeData,
  selectedTagFilter,
  activeFilterNoticeId,
  triggerRef,
  matchMode = 'all',
  onSelectTagFilter,
  onChangeTagFilters,
  onChangeMatchMode,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showMore, setShowMore] = useState(false);

  const selectedIds = useMemo(() => {
    const valid = new Set(tags.map((tag) => tag.id));
    return normalizeTagIds(selectedTagFilter).filter((id) => valid.has(id));
  }, [tags, selectedTagFilter]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const activeTags = useMemo(
    () => selectedIds.flatMap((id) => {
      const tag = tags.find((item) => item.id === id);
      return tag ? [tag] : [];
    }),
    [selectedIds, tags],
  );

  const { totalDocs, counts, flatDocs } = useMemo(() => countVisibleDocsByTag(treeData), [treeData]);
  const { primary, secondary, unusedCount } = useMemo(
    () => partitionDirectoryTags(tags, counts, selectedIds, 8),
    [tags, counts, selectedIds],
  );

  const matchCount = useMemo(
    () =>
      selectedIds.length > 0
        ? projectDirectoryTagMatches(flatDocs, selectedIds, matchMode).length
        : totalDocs,
    [flatDocs, selectedIds, matchMode, totalDocs],
  );

  const trimmedQuery = query.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;
  const searchResults = useMemo(() => {
    if (!isSearching) return [];
    return [...primary, ...secondary].filter((item) =>
      item.tag.name.toLowerCase().includes(trimmedQuery),
    );
  }, [isSearching, primary, secondary, trimmedQuery]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery('');
      setShowMore(false);
    }
  };

  const toggleTag = (tagId: string) => {
    if (onChangeTagFilters) {
      const next = selectedSet.has(tagId)
        ? selectedIds.filter((id) => id !== tagId)
        : [...selectedIds, tagId];
      onChangeTagFilters(next);
      return;
    }
    onSelectTagFilter?.(selectedSet.has(tagId) ? '' : tagId);
  };

  const clearAllAndClose = () => {
    if (onChangeTagFilters) {
      onChangeTagFilters([]);
    } else {
      onSelectTagFilter?.('');
    }
    handleOpenChange(false);
  };

  const triggerTitle =
    activeTags.length === 0
      ? '按标签筛选'
      : activeTags.length === 1
        ? `已筛选：${activeTags[0].name}`
        : `已筛选 ${activeTags.length} 个标签：${activeTags.map((tag) => tag.name).join('、')}`;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          variant="ghost"
          size="icon-sm"
          aria-label="按标签筛选"
          aria-describedby={activeTags.length > 0 ? activeFilterNoticeId : undefined}
          title={triggerTitle}
          className={cn(
            'h-6 shrink-0 rounded-md [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:min-w-9',
            activeTags.length > 1 ? 'w-auto gap-0.5 px-1.5' : 'w-6',
            activeTags.length > 0
              ? 'bg-accent-soft text-accent hover:bg-accent-soft'
              : 'text-ink-muted hover:text-ink',
          )}
        >
          <Filter size={12} aria-hidden="true" />
          {activeTags.length > 1 && (
            <span className="font-mono-tabular text-[10.5px] font-semibold leading-none" aria-hidden="true">
              {activeTags.length}
            </span>
          )}
          {activeTags.length > 0 && (
            <span className="sr-only">
              {activeTags.length === 1 ? '已筛选' : `已筛选 ${activeTags.length} 个标签`}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className="w-[304px] max-w-[calc(100vw-24px)] max-h-[min(440px,var(--radix-popover-content-available-height))] overflow-y-auto p-2.5"
      >
        {/* Header row: title + count pill + compact "全部文档" reset pill */}
        <div className="flex items-center justify-between gap-2 pb-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-xs font-semibold text-ink">文档标签筛选</span>
            <span className="shrink-0 rounded-full border border-line bg-canvas px-1.5 py-px font-mono-tabular text-[10.5px] text-ink-subtle">
              {tags.length}
            </span>
          </div>
          <button
            type="button"
            onClick={clearAllAndClose}
            aria-pressed={activeTags.length === 0}
            className={cn(
              'nt-focus inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[11.5px] transition-colors',
              activeTags.length === 0
                ? 'border-accent-border bg-accent-soft font-medium text-accent'
                : 'border-line bg-canvas text-ink-muted hover:border-line-strong hover:bg-hover hover:text-ink',
            )}
          >
            {activeTags.length === 0 && <Check size={11} className="shrink-0" aria-hidden="true" />}
            <span>全部文档</span>
            <span className="font-mono-tabular text-[10.5px] opacity-80">{totalDocs}</span>
          </button>
        </div>

        {/* Inline search input (shown when there are more than 6 tags) */}
        {tags.length > 6 && (
          <div className="relative mb-2">
            <Search
              size={12}
              className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-subtle"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索标签…"
              aria-label="搜索标签"
              className="nt-focus h-7 w-full rounded-md border border-line bg-canvas pl-7 pr-7 text-[12px] text-ink placeholder:text-ink-subtle focus:border-accent-border"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清除搜索"
                className="nt-focus absolute right-1 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded text-ink-subtle hover:bg-hover hover:text-ink"
              >
                <X size={11} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {/* Body: search results OR primary + collapsible secondary */}
        {isSearching ? (
          searchResults.length > 0 ? (
            <div className="grid max-h-[220px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
              {searchResults.map((item) => (
                <TagChipButton
                  key={item.tag.id}
                  item={item}
                  active={selectedSet.has(item.tag.id)}
                  onSelect={() => toggleTag(item.tag.id)}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5 rounded-md border border-dashed border-line py-4 text-center">
              <span className="text-[12px] text-ink-muted">未找到匹配的标签</span>
              <button
                type="button"
                onClick={() => setQuery('')}
                className="nt-focus rounded px-2 py-0.5 text-[11.5px] text-accent hover:bg-accent-soft"
              >
                清除搜索
              </button>
            </div>
          )
        ) : (
          <>
            {primary.length > 0 && (
              <div>
                {secondary.length > 0 && (
                  <div className="mb-1.5 flex items-center justify-between px-0.5 text-[11px] font-medium text-ink-subtle">
                    <span>常用标签</span>
                    <span className="text-[10.5px] font-normal">可多选</span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-1.5">
                  {primary.map((item) => (
                    <TagChipButton
                      key={item.tag.id}
                      item={item}
                      active={selectedSet.has(item.tag.id)}
                      onSelect={() => toggleTag(item.tag.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {secondary.length > 0 && (
              <div className={cn(primary.length > 0 && 'mt-2 border-t border-line pt-2')}>
                <button
                  type="button"
                  onClick={() => setShowMore((prev) => !prev)}
                  aria-expanded={showMore}
                  className="nt-focus flex w-full items-center justify-between gap-2 rounded-md px-1 py-1 text-[11.5px] text-ink-muted transition-colors hover:bg-hover hover:text-ink"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="font-medium">更多标签 ({secondary.length})</span>
                    {unusedCount > 0 && (
                      <span className="truncate text-[10.5px] text-ink-subtle">
                        含 {unusedCount} 个未关联
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    size={13}
                    className={cn(
                      'shrink-0 transition-transform duration-150',
                      showMore && 'rotate-180',
                    )}
                    aria-hidden="true"
                  />
                </button>
                {showMore && (
                  <div className="mt-1.5 grid max-h-[144px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
                    {secondary.map((item) => (
                      <TagChipButton
                        key={item.tag.id}
                        item={item}
                        active={selectedSet.has(item.tag.id)}
                        onSelect={() => toggleTag(item.tag.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Compact multi-select status footer */}
        {activeTags.length > 0 && (
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2">
            <span className="min-w-0 truncate font-mono-tabular text-[11px] text-ink-muted" aria-live="polite">
              已选 {activeTags.length} ·{' '}
              <strong className={matchCount === 0 ? 'font-medium text-status-wip' : 'font-medium text-ink'}>
                {matchCount}
              </strong>{' '}
              篇
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {activeTags.length >= 2 && onChangeMatchMode && (
                <div
                  role="group"
                  aria-label="多标签匹配方式"
                  className="inline-flex items-center rounded-md border border-line bg-canvas p-0.5 text-[10.5px]"
                >
                  <button
                    type="button"
                    aria-pressed={matchMode === 'all'}
                    onClick={() => onChangeMatchMode('all')}
                    className={cn(
                      'nt-focus rounded px-1.5 py-0.5 leading-none transition-colors',
                      matchMode === 'all'
                        ? 'bg-accent-soft font-medium text-accent'
                        : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    同时
                  </button>
                  <button
                    type="button"
                    aria-pressed={matchMode === 'any'}
                    onClick={() => onChangeMatchMode('any')}
                    className={cn(
                      'nt-focus rounded px-1.5 py-0.5 leading-none transition-colors',
                      matchMode === 'any'
                        ? 'bg-accent-soft font-medium text-accent'
                        : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    任一
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => handleOpenChange(false)}
                className="nt-focus inline-flex h-6 shrink-0 items-center rounded-md bg-accent-btn px-2.5 text-[11.5px] font-medium text-white transition-colors hover:bg-accent-btn-hover"
              >
                完成
              </button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};
