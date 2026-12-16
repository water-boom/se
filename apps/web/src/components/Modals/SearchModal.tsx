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
} from 'lucide-react';
import { UserRole, type SearchQueryDto, type SearchResultItem } from '@syncnote/shared';
import { kbStore, ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { KnowledgeReviewBadge } from '../KnowledgeReview/KnowledgeReviewBadge';
import { resolveKnowledgeReviewStatus } from '../KnowledgeReview/knowledgeReviewStatus';
import { useKnowledgeReviewIndex } from '../KnowledgeReview/useKnowledgeReviewIndex';
import { DocEmblemIcon } from '../Editor/emblems';
import { useTheme } from '../../stores/themeStore';
import { Dialog, DialogContent, DialogDescription, DialogTitle, Badge, Kbd, ScrollArea } from '../ui';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { matchesLocalSearchFilters, resolveSearchDateWindow, type SearchUpdatedRange } from './searchFilters';

export { resolveUpdatedAfterIso, type SearchUpdatedRange } from './searchFilters';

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

export interface SearchModalResult {
  doc: ExtendedDocNode;
  matchedSnippet: string;
  workspaceName?: string;
}

export async function executeMultiFilterSearch(params: {
  scope: SearchScope;
  workspaceId?: string;
  query: string;
  onlyLocked: boolean;
  selectedTagId: string;
  updatedRange: SearchUpdatedRange;
  authorId?: string;
  startDate?: string;
  endDate?: string;
  nowMs?: number;
}): Promise<SearchResultItem[]> {
  const trimmed = params.query.trim();
  const { updatedAfter, updatedBefore, error } = resolveSearchDateWindow(
    params.updatedRange, params.startDate, params.endDate, params.nowMs,
  );
  if (error) throw new Error(error);
  const queryDto: SearchQueryDto = {
    ...(trimmed ? { q: trimmed } : {}),
    ...(params.onlyLocked ? { isLocked: true } : {}),
    ...(params.scope === 'workspace' && params.selectedTagId ? { tagId: params.selectedTagId } : {}),
    ...(params.authorId ? { createdBy: params.authorId } : {}),
    ...(updatedAfter ? { updatedAfter } : {}),
    ...(updatedBefore ? { updatedBefore } : {}),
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
          createdBy: item.createdBy ?? foundLocal.createdBy,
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
  const [onlyLocked, setOnlyLocked] = useState(false);
  const [selectedTagId, setSelectedTagId] = useState('');
  const [authorId, setAuthorId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{ key: string; items?: SearchModalResult[]; error?: string }>();
  const [workspaceTags, setWorkspaceTags] = useState<TagItem[]>(() => kbStore.getTags());
  const { resolved, toggle: toggleTheme } = useTheme();
  const activeWorkspace = kbStore.getActiveWorkspace();
  const activeWorkspaceId = activeWorkspace?.id;
  const canCreate = Boolean(activeWorkspace && activeWorkspace.role !== UserRole.VIEWER);
  const signedIn = Boolean(apiClient.getToken() && !kbStore.getIsDemoMode());

  const clearFilters = () => {
    setOnlyLocked(false);
    setSelectedTagId('');
    setUpdatedRange('all');
    setAuthorId('');
    setStartDate('');
    setEndDate('');
  };

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setScope('workspace');
      setResponse(undefined);
      clearFilters();
      setWorkspaceTags([...kbStore.getTags()]);
    }
  }, [isOpen]);

  const trimmed = query.trim();
  const searchDate = useMemo(() => Date.now(), [isOpen, trimmed, scope, updatedRange, startDate, endDate, attempt]);
  const dateWindow = resolveSearchDateWindow(updatedRange, startDate, endDate, searchDate);
  const workspaceTagId = scope === 'workspace' ? selectedTagId : '';
  const hasActiveFilter = Boolean(onlyLocked || workspaceTagId || authorId ||
    dateWindow.updatedAfter || dateWindow.updatedBefore || dateWindow.error);
  const searchActive = Boolean(trimmed || hasActiveFilter);
  const canRequest = signedIn && (scope === 'all' || Boolean(activeWorkspaceId));
  const requestKey = JSON.stringify([activeWorkspaceId, scope, trimmed, onlyLocked, workspaceTagId, authorId,
    dateWindow.updatedAfter, dateWindow.updatedBefore, attempt]);
  const matchingResponse = response?.key === requestKey ? response : undefined;
  const searching = isOpen && canRequest && searchActive && !dateWindow.error && !matchingResponse;
  const searchError = canRequest && searchActive && !dateWindow.error ? matchingResponse?.error : undefined;

  useEffect(() => {
    if (!isOpen || !canRequest || !searchActive || dateWindow.error) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      const workspaceNameMap = new Map(kbStore.getWorkspaces().map((ws) => [ws.id, ws.name]));
      void executeMultiFilterSearch({
        scope,
        workspaceId: activeWorkspaceId,
        query: trimmed,
        onlyLocked,
        selectedTagId: workspaceTagId,
        updatedRange,
        authorId,
        startDate,
        endDate,
        nowMs: searchDate,
      }).then((items) => {
        if (!cancelled) setResponse({ key: requestKey, items: mapBackendSearchItems(items, activeWorkspaceId, workspaceNameMap) });
      }).catch((error: unknown) => {
        if (!cancelled) setResponse({ key: requestKey, error: formatApiErrorMessage(error, '无法完成全文检索') });
      });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, canRequest, searchActive, dateWindow.error, requestKey, scope, activeWorkspaceId,
    trimmed, onlyLocked, workspaceTagId, updatedRange, authorId, startDate, endDate, searchDate]);

  const useLocalFallback = !canRequest || Boolean(searchError);
  const results = useMemo<SearchModalResult[]>(() => {
    if (!isOpen || !searchActive || dateWindow.error) return [];
    if (!useLocalFallback) return matchingResponse?.items ?? [];
    const criteria = {
      isLocked: onlyLocked ? true : undefined,
      tagId: workspaceTagId,
      createdBy: authorId,
      updatedAfter: dateWindow.updatedAfter,
      updatedBefore: dateWindow.updatedBefore,
    };
    const matches = (doc: ExtendedDocNode) => matchesLocalSearchFilters(doc, criteria);
    const localItems = trimmed
      ? kbStore.search(trimmed).filter(({ doc }) => matches(doc))
      : kbStore.getAllDocs().filter(matches)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
          .map((doc) => ({ doc, matchedSnippet: '' }));
    return localItems.slice(0, 30).map((item) => ({ ...item, workspaceName: activeWorkspace?.name }));
  }, [isOpen, searchActive, useLocalFallback, matchingResponse?.items, dateWindow.error, dateWindow.updatedAfter,
    dateWindow.updatedBefore, onlyLocked, workspaceTagId, authorId, trimmed, activeWorkspace?.name]);

  const tagMap = useMemo(() => new Map(workspaceTags.map((tag) => [tag.id, tag])), [workspaceTags]);
  const authorOptions = new Map<string, string>();
  if (scope === 'all') {
    for (const ws of kbStore.getWorkspaces()) {
      for (const member of kbStore.getMembers(ws.id)) authorOptions.set(member.userId, member.username);
    }
  } else {
    for (const member of kbStore.getMembers(activeWorkspaceId)) authorOptions.set(member.userId, member.username);
  }
  const me = apiClient.getCurrentUser();
  if (me) authorOptions.set(me.id, `${me.username}（我）`);

  const recentDocs = isOpen && !searchActive
    ? kbStore.getAllDocs().slice()
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 5)
    : [];
  const reviewDocs = searchActive ? results.map(({ doc }) => doc) : recentDocs;
  const reviewIndex = useKnowledgeReviewIndex(
    reviewDocs,
    isOpen && signedIn && (!searchActive || !useLocalFallback),
    `${activeWorkspaceId ?? ''}:${scope}`,
  );

  const stopCommandKeys = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key.startsWith('Arrow')) event.stopPropagation();
  };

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
        <KnowledgeReviewBadge status={resolveKnowledgeReviewStatus(reviewIndex.reviews.get(doc.id), doc.reviewAt)} />
        {doc.createdBy && authorOptions.has(doc.createdBy) && (
          <span className="max-w-[14rem] truncate">作者：{authorOptions.get(doc.createdBy)}</span>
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
      <DialogContent className="flex max-h-[85vh] max-w-[580px] flex-col overflow-hidden p-0 supports-[height:100dvh]:max-h-[85dvh]">
        <DialogTitle className="sr-only">全局命令与知识检索</DialogTitle>
        <DialogDescription className="sr-only">
          搜索工作空间文档标题与正文。可按作者、更新时间和定稿锁筛选，并查看各篇内容的核验状态。
        </DialogDescription>
        <Command shouldFilter={false} className="flex min-h-0 flex-1 flex-col bg-transparent text-ink">
          <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2 sm:px-4">
            <Search size={16} className="shrink-0 text-accent" aria-hidden="true" />
            <Command.Input
              aria-label="搜索知识库"
              value={query}
              onValueChange={setQuery}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
                  event.stopPropagation();
                }
              }}
              placeholder="搜索规范、指南和项目决策…"
              autoFocus
              className="nt-bare-input min-w-0 flex-1 bg-transparent py-2 text-[13.5px] text-ink placeholder:text-ink-subtle focus:outline-none"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} onKeyDown={stopCommandKeys} className="shrink-0 px-1 text-xs text-ink-muted hover:text-ink">
                清空<span className="sr-only">搜索</span>
              </button>
            )}
            <button type="button" onClick={onClose} onKeyDown={stopCommandKeys} aria-label="关闭检索"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-hover hover:text-ink">
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-sidebar/70 px-3 py-2 sm:px-4" onKeyDown={stopCommandKeys}>
            <div role="group" aria-label="检索范围" className="inline-flex items-center rounded-md border border-line bg-surface p-0.5">
              {([
                ['workspace', '当前空间'],
                ['all', '全部空间'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={scope === value}
                  onClick={() => {
                    setScope(value);
                    if (value === 'all') setSelectedTagId('');
                    if (value === 'workspace' && authorId && authorId !== me?.id
                      && !kbStore.getMembers(activeWorkspaceId).some((member) => member.userId === authorId)) setAuthorId('');
                  }}
                  className={`min-h-8 rounded px-2 text-xs font-medium ${scope === value ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button type="button" aria-pressed={onlyLocked} onClick={() => setOnlyLocked((value) => !value)}
              className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs ${
                onlyLocked ? 'border-accent-border bg-accent-soft text-accent' : 'border-line bg-surface text-ink-muted'
              }`}>
              <Lock size={10} aria-hidden="true" />仅看已定稿
            </button>
            {hasActiveFilter && (
              <button type="button" onClick={clearFilters} className="min-h-8 px-2 text-xs text-accent hover:underline">
                清除筛选
              </button>
            )}
          </div>

          <ScrollArea className="min-h-0 max-h-[440px] flex-1 overscroll-contain" viewportClassName="max-h-[440px]">
            <details className="mx-3 my-2 rounded-md border border-line bg-surface text-xs sm:mx-4" onKeyDown={stopCommandKeys}>
              <summary className="cursor-pointer px-2.5 py-2 font-medium text-ink">按作者、时间或标签筛选</summary>
              <div className="space-y-2 border-t border-line px-2.5 py-2">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="grid min-w-0 gap-1 text-ink-muted">
                    作者（页面创建者）
                    <select aria-label="作者（页面创建者）" className="nt-input h-9 w-full rounded px-2 text-xs" value={authorId} onChange={(event) => setAuthorId(event.target.value)}>
                      <option value="">全部作者</option>
                      {authorId && !authorOptions.has(authorId) && <option value={authorId}>已选作者</option>}
                      {[...authorOptions.entries()].sort((a, b) => a[1].localeCompare(b[1], 'zh-CN')).map(([id, name]) => (
                        <option key={id} value={id}>{name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="grid min-w-0 gap-1 text-ink-muted">
                    更新时间范围
                    <select aria-label="更新时间范围" className="nt-input h-9 w-full rounded px-2 text-xs" value={updatedRange}
                      onChange={(event) => setUpdatedRange(event.target.value as SearchUpdatedRange)}>
                      <option value="all">全部时间</option>
                      <option value="7d">近 7 天</option>
                      <option value="30d">近 30 天</option>
                      <option value="90d">近 90 天</option>
                      <option value="custom">自定义日期</option>
                    </select>
                  </label>
                </div>
                {scope === 'all' && <p className="text-[11px] text-ink-muted">作者候选来自已加载的空间成员；所选作者在全部有权访问的空间中检索。</p>}
                {updatedRange === 'custom' && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="grid min-w-0 gap-1 text-ink-muted">
                      起始日期
                      <input type="date" className="nt-input h-9 w-full min-w-0 rounded px-2 text-xs" value={startDate}
                        aria-invalid={Boolean(dateWindow.error)} onChange={(event) => setStartDate(event.target.value)} />
                    </label>
                    <label className="grid min-w-0 gap-1 text-ink-muted">
                      结束日期
                      <input type="date" className="nt-input h-9 w-full min-w-0 rounded px-2 text-xs" value={endDate}
                        aria-invalid={Boolean(dateWindow.error)} onChange={(event) => setEndDate(event.target.value)} />
                    </label>
                    <p className="text-[11px] text-ink-muted sm:col-span-2">按本地日期计算，包含结束日。可只填一端。</p>
                  </div>
                )}
                {scope === 'workspace' && workspaceTags.length > 0 && (
                  <label className="grid min-w-0 gap-1 text-ink-muted">
                    标签
                    <select aria-label="标签" className="nt-input h-9 w-full rounded px-2 text-xs" value={selectedTagId}
                      onChange={(event) => setSelectedTagId(event.target.value)}>
                      <option value="">全部标签</option>
                      {workspaceTags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
                    </select>
                  </label>
                )}
              </div>
            </details>

            {dateWindow.error && <p role="alert" className="mx-4 my-2 text-xs text-ink">{dateWindow.error}</p>}
            {searching && <p role="status" className="mx-4 my-3 text-xs text-ink-muted">正在检索{scope === 'all' ? '全部有权访问的空间' : '当前空间'}…</p>}
            {searchError && (
              <div role="status" className="mx-4 my-2 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                全文检索未完成：{searchError}。以下仅为当前空间的本地匹配。
                <button type="button" className="text-accent hover:underline" onKeyDown={stopCommandKeys}
                  onClick={() => setAttempt((value) => value + 1)}>重试检索</button>
              </div>
            )}
            {searchActive && !canRequest && !dateWindow.error && (
              <p role="status" className="mx-4 my-2 text-xs text-ink-muted">当前只检索本地可见的空间内容；无法执行跨空间检索。</p>
            )}
            {reviewIndex.error && (
              <p role="status" className="mx-4 my-2 text-xs text-ink-muted">
                核验状态暂无法读取。{' '}
                <button type="button" className="text-accent hover:underline" onKeyDown={stopCommandKeys} onClick={reviewIndex.refresh}>
                  重试核验状态
                </button>
              </p>
            )}

            <Command.List className="p-2 pb-6">
              {!searchActive ? (
                <>
                  {recentDocs.length > 0 && (
                    <Command.Group
                      heading="当前空间最近更新"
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
                    {canCreate && onOpenTemplates && (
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
                    {canCreate && onCreateDoc && (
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
              ) : searching || dateWindow.error ? null : results.length === 0 ? (
                <div role="status" className="space-y-1 px-3 py-8 text-center text-xs text-ink-muted">
                  <p>{trimmed ? '没有匹配的知识页面。' : '当前筛选条件下没有匹配的知识页面。'}</p>
                  <p>试试更短的关键词、清除筛选，或切换到全部空间。</p>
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
                  {results.length === 30 && <p className="px-2.5 py-1 text-xs text-ink-muted">最多展示 30 条结果，可缩小检索范围。</p>}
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
