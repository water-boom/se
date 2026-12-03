import React, { useState, useEffect } from 'react';
import { Command } from 'cmdk';
import {
  Search,
  ArrowRight,
  X,
  LayoutDashboard,
  Sun,
  Moon,
  Plus,
  Settings,
} from 'lucide-react';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { DocEmblemIcon } from '../Editor/emblems';
import { useTheme } from '../../stores/themeStore';
import { Dialog, DialogContent, DialogDescription, DialogTitle, Kbd, ScrollArea } from '../ui';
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
  onOpenSettings?: () => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  onSelectDoc,
  onNavigateHome,
  onCreateDoc,
  onOpenSettings,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ doc: ExtendedDocNode; matchedSnippet: string }[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const { resolved, toggle: toggleTheme } = useTheme();

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setResults([]);
      setSearching(false);
      setSearchError('');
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

  const recentDocs = !query.trim()
    ? kbStore
        .getAllDocs()
        .slice()
        .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())
        .slice(0, 5)
    : [];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[540px] overflow-hidden p-0">
        <DialogTitle className="sr-only">全局命令与文档检索</DialogTitle>
        <DialogDescription className="sr-only">
          搜索工作空间文档标题与正文内容，或快速切换主题与工作台视图
        </DialogDescription>
        <Command shouldFilter={false} className="flex flex-col bg-transparent text-ink">
          {/* Clean Input Header (type="text" avoids browser blue X duplicate) */}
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
              placeholder="检索 Noter 文稿标题、正文内容，或执行指令…"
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

          {searchError && query.trim() !== '' && (
            <div
              role="status"
              className="border-b border-line bg-subtle px-4 py-1.5 text-[11px] text-ink-muted"
            >
              {searchError}（当前展示本地目录匹配结果）
            </div>
          )}

          <ScrollArea className="max-h-[340px]">
            <Command.List className="p-2">
              {query.trim() === '' ? (
                <>
                  {recentDocs.length > 0 && (
                    <Command.Group
                      heading="最近文稿"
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
                          <div className="flex min-w-0 items-center gap-2.5">
                            <DocEmblemIcon
                              icon={doc.icon}
                              size={14}
                              className="shrink-0 text-ink-subtle group-data-[selected=true]:text-accent"
                            />
                            <span className="truncate font-medium text-ink">
                              {doc.title || '无标题文稿'}
                            </span>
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
                        <span>新建空白文稿</span>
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
                        <span>前往工作台概览</span>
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
                  未找到与 “{query}” 相关的文稿
                </div>
              ) : (
                results.map(({ doc, matchedSnippet }) => {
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
                            {doc.title || '无标题文稿'}
                          </div>
                          {cleanSnippet ? (
                            <div className="mt-0.5 line-clamp-1 text-[11.5px] text-ink-muted">
                              <HighlightedSnippet text={cleanSnippet} />
                            </div>
                          ) : (
                            <div className="mt-0.5 text-[11px] text-ink-subtle">
                              {doc.isRestricted ? '私人草稿' : '团队文档'}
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

          {/* Quiet Monospace Footer (single ESC hint) */}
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
