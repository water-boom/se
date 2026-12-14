import React, { useState, useEffect, useMemo } from 'react';
import { Command } from 'cmdk';
import {
  Search,
  ArrowRight,
  X,
  LayoutDashboard,
  LayoutTemplate,
  Network,
  Sun,
  Moon,
  Plus,
  Settings,
  Lock,
  ShieldAlert,
  AlertCircle,
  Clock,
} from 'lucide-react';
import type { SearchQueryDto, SearchResultItem } from '@syncnote/shared';
import { kbStore, ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { isDocReviewDue } from '../Dashboard/dashboardInsights';
import { DocEmblemIcon } from '../Editor/emblems';
import { useTheme } from '../../stores/themeStore';
import { Dialog, DialogContent, DialogDescription, DialogTitle, Badge, Kbd, ScrollArea } from '../ui';
import { formatApiErrorMessage } from '../../lib/errorMessage';

export function HighlightedSnippet({ text }: { text: string }) {
  return (
    <>
      {text.split(/(<em>.*?<\/em>)/gi).map((part, index) =>
        /^<em>/i.test(part) ? (
          <mark
            key={index}
            className="rounded-[3px] bg-[var(--nt-mark-bg)] px-0.5 text-ink"
          >
            {part.slice(4, -5)}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

export type SearchScope = 'workspace' | 'all';
export type SearchUpdatedRange = 'all' | '7d' | '30d' | '90d';

export interface SearchModalResult {
  doc: ExtendedDocNode;
  matchedSnippet: string;
  workspaceName?: string;
}

const UPDATED_RANGE_DAYS: Record<Exclude<SearchUpdatedRange, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

export function resolveUpdatedAfterIso(
  range: SearchUpdatedRange,
  nowMs = Date.now(),
): string | undefined {
  if (range === 'all') return undefined;
  const days = UPDATED_RANGE_DAYS[range];
  return new Date(nowMs - days * 24 * 60 * 60 * 1000).toISOString();
}

export async function executeMultiFilterSearch(params: {
  scope: SearchScope;
  workspaceId?: string;
  query: string;
  onlyLocked: boolean;
  selectedTagId: string;
  updatedRange: SearchUpdatedRange;
  nowMs?: number;
}): Promise<SearchResultItem[]> {
  const trimmed = params.query.trim();
  const updatedAfter = resolveUpdatedAfterIso(params.updatedRange, params.nowMs);
  const queryDto: SearchQueryDto = {
    ...(trimmed ? { q: trimmed } : {}),
    ...(params.onlyLocked ? { isLocked: true } : {}),
    ...(params.scope === 'workspace' && params.selectedTagId ? { tagId: params.selectedTagId } : {}),
    ...(updatedAfter ? { updatedAfter } : {}),
    limit: 30,
  };

  if (params.scope === 'all') {
    return apiClient.searchAllWorkspaces(queryDto);
  }
  if (!params.workspaceId) return [];
  return apiClient.search(params.workspaceId, queryDto);
}

export function mapBackendSearchItems(
  items: SearchResultItem[],
  activeWorkspaceId?: string,
  workspaceNameMap?: Map<string, string>,
): SearchModalResult[] {
  return items.map((item) => {
    const resolvedWsId = item.workspaceId || activeWorkspaceId || '';
    const isCurrentWs = !item.workspaceId || item.workspaceId === activeWorkspaceId;
    const foundLocal = isCurrentWs ? kbStore.findDoc(item.docId) : undefined;
    const rawSnippet = item.highlightedContent || item.highlightedTitle || '';
    const doc: ExtendedDocNode = foundLocal
      ? {
          ...foundLocal,
          title: item.title || foundLocal.title,
          isLocked: item.isLocked ?? foundLocal.isLocked,
          reviewAt: item.reviewAt !== undefined ? item.reviewAt : foundLocal.reviewAt,
          tags: item.tagIds ?? foundLocal.tags,
          updatedAt: item.updatedAt || foundLocal.updatedAt,
          workspaceId: resolvedWsId || foundLocal.workspaceId,
        }
      : ({
          id: item.docId,
          title: item.title,
          treePath: item.treePath || '',
          workspaceId: resolvedWsId,
          rank: '',
          parentId: null,
          isRestricted: false,
          isLocked: Boolean(item.isLocked),
          lockedBy: null,
          reviewAt: item.reviewAt ?? null,
          tags: item.tagIds || [],
          createdBy: item.createdBy,
          createdAt: '',
          updatedAt: item.updatedAt || '',
        } as ExtendedDocNode);

    return {
      doc,
      matchedSnippet: rawSnippet !== item.title ? rawSnippet : '',
      workspaceName: item.workspaceName || workspaceNameMap?.get(resolvedWsId),
    };
  });
}

export function resolveSearchResultNavigation(
  doc: Pick<ExtendedDocNode, 'id' | 'workspaceId'>,
  activeWorkspaceId: string | undefined,
  onSelectDoc: (docId: string) => void,
  onSelectCrossWorkspaceDoc?: (workspaceId: string, docId: string) => void,
): void {
  if (
    doc.workspaceId &&
    doc.workspaceId !== activeWorkspaceId &&
    onSelectCrossWorkspaceDoc
  ) {
    onSelectCrossWorkspaceDoc(doc.workspaceId, doc.id);
    return;
  }
  onSelectDoc(doc.id);
}

export interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectDoc: (docId: string) => void;
  onSelectCrossWorkspaceDoc?: (workspaceId: string, docId: string) => void;
  onNavigateHome?: () => void;
  onCreateDoc?: () => void;
  onOpenTemplates?: () => void;
  onOpenTopology?: () => void;
  onOpenSettings?: () => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  onSelectDoc,
  onSelectCrossWorkspaceDoc,
  onNavigateHome,
  onCreateDoc,
  onOpenTemplates,
  onOpenTopology,
  onOpenSettings,
}) => {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('workspace');
  const [updatedRange, setUpdatedRange] = useState<SearchUpdatedRange>('all');
  const [results, setResults] = useState<SearchModalResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [onlyLocked, setOnlyLocked] = useState(false);
  const [selectedTagId, setSelectedTagId] = useState('');
  const [workspaceTags, setWorkspaceTags] = useState<TagItem[]>(() => kbStore.getTags());
  const { resolved, toggle: toggleTheme } = useTheme();

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setScope('workspace');
      setUpdatedRange('all');
      setResults([]);
      setSearching(false);
      setSearchError('');
      setOnlyLocked(false);
      setSelectedTagId('');
      setWorkspaceTags([...kbStore.getTags()]);
    }
  }, [isOpen]);

  const hasActiveFilter =
    onlyLocked ||
    (scope === 'workspace' && Boolean(selectedTagId)) ||
    updatedRange !== 'all';

  useEffect(() => {
    if (!isOpen) return;
    let isCancelled = false;
    const trimmed = query.trim();
    if (!trimmed && !hasActiveFilter) {
      setResults([]);
      setSearching(false);
      setSearchError('');
      return;
    }

    const activeWs = kbStore.getActiveWorkspace();
    const workspaceNameMap = new Map(
      kbStore.getWorkspaces().map((ws) => [ws.id, ws.name]),
    );
    const updatedAfterIso = resolveUpdatedAfterIso(updatedRange);
    const cutoffMs = updatedAfterIso ? new Date(updatedAfterIso).getTime() : null;

    const matchesLocal = (doc: ExtendedDocNode) => {
      if (onlyLocked && !doc.isLocked) return false;
      if (scope === 'workspace' && selectedTagId && !(doc.tags || []).includes(selectedTagId)) {
        return false;
      }
      if (cutoffMs !== null) {
        const ts = new Date(doc.updatedAt || 0).getTime();
        if (Number.isNaN(ts) || ts < cutoffMs) return false;
      }
      return true;
    };

    const localResults: SearchModalResult[] = trimmed
      ? kbStore
          .search(trimmed)
          .filter(({ doc }) => matchesLocal(doc))
          .map((item) => ({ ...item, workspaceName: activeWs?.name }))
      : kbStore
          .getAllDocs()
          .filter(matchesLocal)
          .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())
          .map((doc) => ({ doc, matchedSnippet: '', workspaceName: activeWs?.name }));

    setResults(localResults);
    setSearchError('');

    let timer: ReturnType<typeof setTimeout> | undefined;
    if (apiClient.getToken() && !kbStore.getIsDemoMode() && (scope === 'all' || Boolean(activeWs?.id))) {
      setSearching(true);
      timer = setTimeout(() => {
        executeMultiFilterSearch({
          scope,
          workspaceId: activeWs?.id,
          query: trimmed,
          onlyLocked,
          selectedTagId,
          updatedRange,
        })
          .then((backendItems) => {
            if (isCancelled || !backendItems) return;
            setResults(mapBackendSearchItems(backendItems, activeWs?.id, workspaceNameMap));
          })
          .catch((err) => {
            if (!isCancelled) {
              setSearchError(formatApiErrorMessage(err, '全文检索暂不可用，已展示本地匹配结果'));
            }
          })
          .finally(() => {
            if (!isCancelled) setSearching(false);
          });
      }, 220);
    } else {
      setSearching(false);
    }

    return () => {
      isCancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isOpen, query, scope, onlyLocked, selectedTagId, updatedRange, hasActiveFilter]);

  const tagMap = useMemo(() => {
    const map = new Map<string, TagItem>();
    for (const tag of workspaceTags) map.set(tag.id, tag);
    return map;
  }, [workspaceTags]);

  const recentDocs = !query.trim() && !hasActiveFilter
    ? kbStore
        .getAllDocs()
        .slice()
        .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())
        .slice(0, 5)
    : [];

  const activeWorkspaceId = kbStore.getActiveWorkspace()?.id;

  const handleSelectResult = (doc: ExtendedDocNode) => {
    resolveSearchResultNavigation(
      doc,
      activeWorkspaceId,
      onSelectDoc,
      onSelectCrossWorkspaceDoc,
    );
    onClose();
  };

  const getAncestorPathLabel = (docId: string) => {
    const trail = kbStore.getBreadcrumbTrail(docId);
    if (trail.length <= 1) return '空间根目录';
    return trail
      .slice(0, -1)
      .map((item) => item.title || '无标题章节')
      .join(' › ');
  };

  const renderDocMetaPills = (doc: ExtendedDocNode, workspaceName?: string) => {
    const isCurrentWorkspaceDoc = !doc.workspaceId || doc.workspaceId === activeWorkspaceId;
    const resolvedTags = isCurrentWorkspaceDoc
      ? (doc.tags || [])
          .map((tid) => tagMap.get(tid))
          .filter((t): t is TagItem => Boolean(t))
      : [];

    return (
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-ink-subtle">
        {scope === 'all' && workspaceName && (
          <span className="inline-flex items-center rounded bg-subtle px-1.5 py-0 text-[10px] font-medium text-ink-muted">
            {workspaceName}
          </span>
        )}
        {isCurrentWorkspaceDoc && (
          <span className="truncate max-w-[220px]">{getAncestorPathLabel(doc.id)}</span>
        )}
        {doc.isLocked && (
          <Badge variant="accent" className="gap-0.5 px-1.5 py-0 text-[9.5px]">
            <Lock size={9} />
            <span>已定稿</span>
          </Badge>
        )}
        {isDocReviewDue(doc.reviewAt) && (
          <Badge
            variant="neutral"
            className="gap-0.5 border border-amber-500/40 bg-amber-500/10 px-1.5 py-0 text-[9.5px] text-amber-700 dark:text-amber-300"
          >
            <AlertCircle size={9} />
            <span>已到复审期</span>
          </Badge>
        )}
        {doc.isRestricted && (
          <Badge variant="neutral" className="gap-0.5 px-1.5 py-0 text-[9.5px]">
            <ShieldAlert size={9} />
            <span>受限</span>
          </Badge>
        )}
        {resolvedTags.slice(0, 2).map((tag) => (
          <span
            key={tag.id}
            className="inline-flex items-center gap-1 rounded bg-subtle px-1.5 py-0 text-[10px] text-ink-muted"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: tag.color }}
            />
            <span>{tag.name}</span>
          </span>
        ))}
      </div>
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85vh] max-w-[580px] flex-col overflow-hidden p-0">
        <DialogTitle className="sr-only">全局命令与知识检索</DialogTitle>
        <DialogDescription className="sr-only">
          搜索工作空间文档标题与正文内容，按定稿状态与标签过滤，或快速执行知识库操作
        </DialogDescription>
        <Command shouldFilter={false} className="flex min-h-0 flex-1 flex-col bg-transparent text-ink">
          {/* Search Input Header */}
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            <Search size={15} className="shrink-0 text-accent" aria-hidden="true" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
                  e.stopPropagation();
                }
              }}
              placeholder="检索知识库标题、正文、章节或执行指令…"
              autoFocus
              className="nt-bare-input flex-1 bg-transparent py-0.5 text-[13.5px] text-ink placeholder:text-ink-subtle focus:outline-none"
            />
            {searching && (
              <span role="status" aria-live="polite" className="shrink-0 text-[11px] text-ink-subtle">
                检索中…
              </span>
            )}
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
                className="rounded-md p-1 text-ink-subtle transition-colors hover:bg-hover hover:text-ink"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Scope Switch & Multi-Filter Bar */}
          <div className="space-y-1.5 border-b border-line bg-sidebar/70 px-4 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="tablist" aria-label="检索范围" className="inline-flex items-center rounded-md border border-line bg-surface p-0.5">
                <button
                  type="button"
                  role="tab"
                  aria-selected={scope === 'workspace'}
                  onClick={() => setScope('workspace')}
                  className={`rounded-[4px] px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                    scope === 'workspace'
                      ? 'bg-accent-soft text-accent'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  当前空间
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scope === 'all'}
                  onClick={() => {
                    setScope('all');
                    setSelectedTagId('');
                  }}
                  className={`rounded-[4px] px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                    scope === 'all'
                      ? 'bg-accent-soft text-accent'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  全部空间
                </button>
              </div>

              <div role="group" aria-label="更新时间范围" className="flex flex-wrap items-center gap-1">
                <Clock size={11} className="mr-0.5 text-ink-subtle" aria-hidden="true" />
                {(
                  [
                    { id: 'all', label: '全部时间' },
                    { id: '7d', label: '近 7 天' },
                    { id: '30d', label: '近 30 天' },
                    { id: '90d', label: '近 90 天' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={updatedRange === preset.id}
                    onClick={() => setUpdatedRange(preset.id)}
                    className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                      updatedRange === preset.id
                        ? 'border-accent-border bg-accent-soft text-accent'
                        : 'border-line bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              role="group"
              aria-label="检索过滤条件"
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                aria-pressed={!hasActiveFilter}
                onClick={() => {
                  setOnlyLocked(false);
                  setSelectedTagId('');
                  setUpdatedRange('all');
                }}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                  !hasActiveFilter
                    ? 'border-accent-border bg-accent-soft text-accent'
                    : 'border-line bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                全部范围
              </button>

              <button
                type="button"
                aria-pressed={onlyLocked}
                onClick={() => setOnlyLocked((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                  onlyLocked
                    ? 'border-accent-border bg-accent-soft text-accent'
                    : 'border-line bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                <Lock size={10} />
                <span>仅看已定稿</span>
              </button>

              {scope === 'workspace' &&
                workspaceTags.map((tag) => {
                  const active = selectedTagId === tag.id;
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedTagId(active ? '' : tag.id)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-accent-border bg-accent-soft text-accent'
                          : 'border-line bg-surface text-ink-muted hover:text-ink'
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
            </div>
          </div>

          {searchError && (query.trim() !== '' || hasActiveFilter) && (
            <div
              role="status"
              className="border-b border-line bg-subtle px-4 py-1.5 text-[11px] text-ink-muted"
            >
              {searchError}（当前展示本地目录匹配结果）
            </div>
          )}

          <ScrollArea
            className="min-h-0 max-h-[360px] flex-1 overscroll-contain"
            viewportClassName="max-h-[360px]"
          >
            <Command.List className="p-2 pb-6">
              {query.trim() === '' && !hasActiveFilter ? (
                <>
                  {recentDocs.length > 0 && (
                    <Command.Group
                      heading="最近更新章节"
                      className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-subtle"
                    >
                      {recentDocs.map((doc) => (
                        <Command.Item
                          key={doc.id}
                          value={doc.id}
                          onSelect={() => {
                            onSelectDoc(doc.id);
                            onClose();
                          }}
                          className="group flex cursor-pointer items-center justify-between rounded-md px-2.5 py-2 text-xs text-ink-muted transition-colors data-[selected=true]:bg-active data-[selected=true]:text-ink"
                        >
                          <div className="flex min-w-0 items-start gap-2.5">
                            <DocEmblemIcon
                              icon={doc.icon}
                              size={14}
                              className="mt-0.5 shrink-0 text-ink-subtle group-data-[selected=true]:text-accent"
                            />
                            <div className="min-w-0">
                              <div className="truncate font-medium text-ink">
                                {doc.title || '无标题知识页'}
                              </div>
                              {renderDocMetaPills(doc)}
                            </div>
                          </div>
                          <ArrowRight
                            size={12.5}
                            className="shrink-0 text-ink-subtle opacity-0 transition-opacity group-data-[selected=true]:opacity-100"
                          />
                        </Command.Item>
                      ))}
                    </Command.Group>
                  )}

                  <Command.Group
                    heading="快捷操作"
                    className="mt-1 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-subtle"
                  >
                    {onOpenTemplates && (
                      <Command.Item
                        value="cmd-templates"
                        onSelect={() => {
                          onClose();
                          onOpenTemplates();
                        }}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                      >
                        <LayoutTemplate size={13.5} className="text-accent" />
                        <span>从团队标准模板新建页面…</span>
                      </Command.Item>
                    )}
                    {onCreateDoc && (
                      <Command.Item
                        value="cmd-create-doc"
                        onSelect={() => {
                          onCreateDoc();
                          onClose();
                        }}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                      >
                        <Plus size={13.5} className="text-accent" />
                        <span>新建空白知识页</span>
                      </Command.Item>
                    )}
                    {onNavigateHome && (
                      <Command.Item
                        value="cmd-home"
                        onSelect={() => {
                          onNavigateHome();
                          onClose();
                        }}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                      >
                        <LayoutDashboard size={13.5} className="text-ink-subtle" />
                        <span>前往知识库门户</span>
                      </Command.Item>
                    )}
                    {onOpenTopology && (
                      <Command.Item
                        value="cmd-topology-graph"
                        onSelect={() => {
                          onClose();
                          onOpenTopology();
                        }}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                      >
                        <Network size={13.5} className="text-accent" />
                        <span>打开空间知识拓扑图谱</span>
                      </Command.Item>
                    )}
                    <Command.Item
                      value="cmd-theme"
                      onSelect={() => {
                        toggleTheme();
                        onClose();
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                    >
                      {resolved === 'dark' ? (
                        <Sun size={13.5} className="text-ink-subtle" />
                      ) : (
                        <Moon size={13.5} className="text-ink-subtle" />
                      )}
                      <span>切换至{resolved === 'dark' ? '宣纸浅色' : '墨玉深色'}外观</span>
                    </Command.Item>
                    {onOpenSettings && (
                      <Command.Item
                        value="cmd-settings"
                        onSelect={() => {
                          onOpenSettings();
                          onClose();
                        }}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                      >
                        <Settings size={13.5} className="text-ink-subtle" />
                        <span>打开系统与空间设置</span>
                      </Command.Item>
                    )}
                  </Command.Group>
                </>
              ) : results.length === 0 ? (
                <div className="py-12 text-center text-xs text-ink-subtle">
                  {query.trim()
                    ? `未找到与 “${query}” 匹配的知识页面`
                    : '当前过滤条件下暂无匹配的知识页面'}
                </div>
              ) : (
                <Command.Group
                  heading={
                    query.trim()
                      ? `检索结果 (${results.length})`
                      : `已筛选章节 (${results.length})`
                  }
                  className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-subtle"
                >
                  {results.map(({ doc, matchedSnippet, workspaceName }) => {
                    const cleanSnippet =
                      matchedSnippet &&
                      matchedSnippet.replace(/<[^>]+>/g, '').trim() !== (doc.title || '').trim()
                        ? matchedSnippet
                        : doc.contentMd?.replace(/[#*`>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 72) || '';
                    return (
                      <Command.Item
                        key={`${doc.workspaceId || 'ws'}:${doc.id}`}
                        value={`${doc.workspaceId || 'ws'}:${doc.id}`}
                        onSelect={() => handleSelectResult(doc)}
                        className="group flex cursor-pointer items-start justify-between rounded-md px-3 py-2 text-left transition-colors data-[selected=true]:bg-active"
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <DocEmblemIcon
                            icon={doc.icon}
                            size={15}
                            className="mt-0.5 shrink-0 text-ink-muted group-data-[selected=true]:text-accent"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-medium text-ink">
                              {doc.title || '无标题知识页'}
                            </div>
                            {renderDocMetaPills(doc, workspaceName)}
                            {cleanSnippet && (
                              <div className="mt-1 line-clamp-1 text-[11.5px] text-ink-muted">
                                <HighlightedSnippet text={cleanSnippet} />
                              </div>
                            )}
                          </div>
                        </div>
                        <ArrowRight
                          size={13}
                          className="mt-1 shrink-0 text-ink-subtle transition-transform group-data-[selected=true]:translate-x-0.5 group-data-[selected=true]:text-accent"
                        />
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              )}
            </Command.List>
          </ScrollArea>

          {/* Quiet Monospace Footer */}
          <div className="flex shrink-0 items-center justify-between border-t border-line bg-sidebar px-4 py-2 text-[11px] text-ink-subtle">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
                <span>导航</span>
              </span>
              <span className="flex items-center gap-1">
                <Kbd>↵</Kbd>
                <span>打开</span>
              </span>
              <span className="flex items-center gap-1">
                <Kbd>ESC</Kbd>
                <span>关闭</span>
              </span>
            </div>
            <span className="font-mono-tabular">Noter · Command</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
};
