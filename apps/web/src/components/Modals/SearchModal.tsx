import React, { useState, useEffect, useMemo } from 'react';
import { Command } from 'cmdk';
import {
  Search,
  ArrowRight,
  X,
  LayoutDashboard,
  LayoutTemplate,
  Sun,
  Moon,
  Plus,
  Settings,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { kbStore, ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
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

export interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectDoc: (docId: string) => void;
  onNavigateHome?: () => void;
  onCreateDoc?: () => void;
  onOpenTemplates?: () => void;
  onOpenSettings?: () => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  onSelectDoc,
  onNavigateHome,
  onCreateDoc,
  onOpenTemplates,
  onOpenSettings,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ doc: ExtendedDocNode; matchedSnippet: string }[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [onlyLocked, setOnlyLocked] = useState(false);
  const [selectedTagId, setSelectedTagId] = useState('');
  const [workspaceTags, setWorkspaceTags] = useState<TagItem[]>(() => kbStore.getTags());
  const { resolved, toggle: toggleTheme } = useTheme();

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setResults([]);
      setSearching(false);
      setSearchError('');
      setOnlyLocked(false);
      setSelectedTagId('');
      setWorkspaceTags([...kbStore.getTags()]);
    }
  }, [isOpen]);

  useEffect(() => {
    let isCancelled = false;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSearching(false);
      setSearchError('');
      return;
    }

    const localResults = kbStore.search(trimmed);
    setResults(localResults);
    setSearchError('');

    const activeWs = kbStore.getActiveWorkspace();
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (activeWs?.id && apiClient.getToken() && !kbStore.getIsDemoMode()) {
      setSearching(true);
      timer = setTimeout(() => {
        apiClient
          .search(activeWs.id, trimmed)
          .then((backendItems) => {
            if (isCancelled || !backendItems) return;
            const remoteResults: { doc: ExtendedDocNode; matchedSnippet: string }[] =
              backendItems.map((item: any) => {
                const foundLocal = kbStore.findDoc(item.docId);
                const rawSnippet = item.highlightedContent || item.highlightedTitle || '';
                return {
                  doc:
                    foundLocal ||
                    ({
                      id: item.docId,
                      title: item.title,
                      treePath: '',
                      workspaceId: activeWs.id,
                      rank: '',
                      parentId: null,
                      isRestricted: false,
                      isLocked: false,
                      lockedBy: null,
                      createdAt: '',
                      updatedAt: '',
                    } as ExtendedDocNode),
                  matchedSnippet: rawSnippet !== item.title ? rawSnippet : '',
                };
              });
            setResults(remoteResults);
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
  }, [query]);

  const tagMap = useMemo(() => {
    const map = new Map<string, TagItem>();
    for (const tag of workspaceTags) map.set(tag.id, tag);
    return map;
  }, [workspaceTags]);

  const hasActiveFilter = onlyLocked || Boolean(selectedTagId);

  const matchesActiveFilter = (doc: ExtendedDocNode) => {
    if (onlyLocked && !doc.isLocked) return false;
    if (selectedTagId && !(doc.tags || []).includes(selectedTagId)) return false;
    return true;
  };

  const filteredBrowseDocs = !query.trim() && hasActiveFilter
    ? kbStore
        .getAllDocs()
        .filter(matchesActiveFilter)
        .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())
    : [];

  const filteredSearchResults = query.trim()
    ? results.filter(({ doc }) => matchesActiveFilter(doc))
    : [];

  const recentDocs = !query.trim() && !hasActiveFilter
    ? kbStore
        .getAllDocs()
        .slice()
        .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())
        .slice(0, 5)
    : [];

  const getAncestorPathLabel = (docId: string) => {
    const trail = kbStore.getBreadcrumbTrail(docId);
    if (trail.length <= 1) return '空间根目录';
    return trail
      .slice(0, -1)
      .map((item) => item.title || '无标题章节')
      .join(' › ');
  };

  const renderDocMetaPills = (doc: ExtendedDocNode) => {
    const resolvedTags = (doc.tags || [])
      .map((tid) => tagMap.get(tid))
      .filter((t): t is TagItem => Boolean(t));

    return (
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-ink-subtle">
        <span className="truncate max-w-[220px]">{getAncestorPathLabel(doc.id)}</span>
        {doc.isLocked && (
          <Badge variant="accent" className="gap-0.5 px-1.5 py-0 text-[9.5px]">
            <Lock size={9} />
            <span>已定稿</span>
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
      <DialogContent className="max-w-[580px] overflow-hidden p-0">
        <DialogTitle className="sr-only">全局命令与知识检索</DialogTitle>
        <DialogDescription className="sr-only">
          搜索工作空间文档标题与正文内容，按定稿状态与标签过滤，或快速执行知识库操作
        </DialogDescription>
        <Command shouldFilter={false} className="flex flex-col bg-transparent text-ink">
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

          {/* Governance & Tag Filter Bar */}
          <div
            role="group"
            aria-label="检索过滤条件"
            className="flex flex-wrap items-center gap-1.5 border-b border-line bg-sidebar/70 px-4 py-2"
          >
            <button
              type="button"
              aria-pressed={!onlyLocked && !selectedTagId}
              onClick={() => {
                setOnlyLocked(false);
                setSelectedTagId('');
              }}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                !onlyLocked && !selectedTagId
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

            {workspaceTags.map((tag) => {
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

          {searchError && query.trim() !== '' && (
            <div
              role="status"
              className="border-b border-line bg-subtle px-4 py-1.5 text-[11px] text-ink-muted"
            >
              {searchError}（当前展示本地目录匹配结果）
            </div>
          )}

          <ScrollArea className="max-h-[360px] overscroll-contain">
            <Command.List className="p-2">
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
              ) : query.trim() === '' && hasActiveFilter ? (
                filteredBrowseDocs.length === 0 ? (
                  <div className="py-12 text-center text-xs text-ink-subtle">
                    当前过滤条件下暂无匹配的知识页面
                  </div>
                ) : (
                  <Command.Group
                    heading={`已筛选章节 (${filteredBrowseDocs.length})`}
                    className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-subtle"
                  >
                    {filteredBrowseDocs.map((doc) => (
                      <Command.Item
                        key={doc.id}
                        value={doc.id}
                        onSelect={() => {
                          onSelectDoc(doc.id);
                          onClose();
                        }}
                        className="group flex cursor-pointer items-center justify-between rounded-md px-3 py-2 text-left transition-colors data-[selected=true]:bg-active"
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
                            {renderDocMetaPills(doc)}
                          </div>
                        </div>
                        <ArrowRight
                          size={13}
                          className="shrink-0 text-ink-subtle transition-transform group-data-[selected=true]:translate-x-0.5 group-data-[selected=true]:text-accent"
                        />
                      </Command.Item>
                    ))}
                  </Command.Group>
                )
              ) : filteredSearchResults.length === 0 ? (
                <div className="py-12 text-center text-xs text-ink-subtle">
                  未找到与 “{query}” 匹配的知识页面
                </div>
              ) : (
                filteredSearchResults.map(({ doc, matchedSnippet }) => {
                  const cleanSnippet =
                    matchedSnippet && matchedSnippet.replace(/<[^>]+>/g, '').trim() !== (doc.title || '').trim()
                      ? matchedSnippet
                      : doc.contentMd?.replace(/[#*`>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 72) || '';
                  return (
                    <Command.Item
                      key={doc.id}
                      value={doc.id}
                      onSelect={() => {
                        onSelectDoc(doc.id);
                        onClose();
                      }}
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
                          {renderDocMetaPills(doc)}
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
                })
              )}
            </Command.List>
          </ScrollArea>

          {/* Quiet Monospace Footer */}
          <div className="flex items-center justify-between border-t border-line bg-sidebar px-4 py-2 text-[11px] text-ink-subtle">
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
