import React, { useState, useEffect, useRef } from 'react';
import { Search, ArrowRight, X } from 'lucide-react';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { DocEmblemIcon } from '../Editor/emblems';

export function HighlightedSnippet({ text }: { text: string }) {
  return (
    <>
      {text.split(/(<em>.*?<\/em>)/gi).map((part, index) =>
        /^<em>/i.test(part) ? (
          <mark
            key={index}
            className="bg-[var(--nt-mark-bg)] text-[var(--nt-ink)] rounded-[3px] px-0.5"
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
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  onSelectDoc,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ doc: ExtendedDocNode; matchedSnippet: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(dialogRef, isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setResults([]);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  useEffect(() => {
    let isCancelled = false;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }

    const localResults = kbStore.search(trimmed);
    setResults(apiClient.getToken() ? [] : localResults);

    const activeWs = kbStore.getActiveWorkspace();
    if (activeWs?.id) {
      apiClient
        .search(activeWs.id, trimmed)
        .then((backendItems) => {
          if (isCancelled) return;
          if (backendItems) {
            const remoteResults: { doc: ExtendedDocNode; matchedSnippet: string }[] =
              backendItems.map((item: any) => {
                const foundLocal = kbStore.findDoc(item.docId);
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
                  matchedSnippet: item.highlightedContent || item.highlightedTitle || item.title,
                };
              });

            setResults(remoteResults);
          }
        })
        .catch(() => {
          // use localResults
        });
    }

    return () => {
      isCancelled = true;
    };
  }, [query]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center pt-[13vh] bg-black/40 backdrop-blur-[5px] animate-in fade-in duration-150 overscroll-contain px-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="全局文档搜索"
        className="nt-popover w-full max-w-[540px] rounded-[12px] overflow-hidden flex flex-col shadow-[var(--nt-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Breathing Search Bar (focus ring stays cleanly on outer panel, never clipping text) */}
        <search className="flex items-center px-4 py-3.5 border-b border-[var(--nt-line)] gap-3 focus-within:bg-[var(--nt-surface)] transition-colors">
          <label htmlFor="global-search-input" className="sr-only">
            搜索文档
          </label>
          <Search size={15} className="text-[var(--nt-accent)] flex-shrink-0" aria-hidden="true" />
          <input
            id="global-search-input"
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter' && results.length > 0) {
                onSelectDoc(results[0].doc.id);
                onClose();
              }
            }}
            placeholder="检索知识库文稿标题或正文内容…"
            className="nt-bare-input flex-1 bg-transparent px-1 py-1 text-[13.5px] text-[var(--nt-ink)] placeholder-[var(--nt-subtle)] font-normal"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="清空搜索"
              className="nt-icon-btn p-1"
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
          <span className="kbd-key flex-shrink-0">ESC</span>
        </search>

        {/* Results List */}
        <div className="max-h-[340px] overflow-y-auto p-2">
          {query.trim() === '' ? (
            <div className="py-12 text-center text-xs text-[var(--nt-subtle)]">
              输入关键词检索团队知识库全量文稿
            </div>
          ) : results.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--nt-subtle)]">
              未找到与 &ldquo;{query}&rdquo; 相关的文稿
            </div>
          ) : (
            <div className="space-y-0.5">
              {results.map(({ doc, matchedSnippet }) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => {
                    onSelectDoc(doc.id);
                    onClose();
                  }}
                  className="w-full text-left flex items-start justify-between px-3 py-2 rounded-[7px] hover:bg-[var(--nt-active)] cursor-pointer transition-colors duration-100 group"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <DocEmblemIcon
                      icon={doc.icon}
                      size={15}
                      className="text-[var(--nt-muted)] group-hover:text-[var(--nt-accent)] mt-0.5 flex-shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--nt-ink)] truncate">
                        {doc.title || '无标题文稿'}
                      </div>
                      <div className="text-[11.5px] text-[var(--nt-muted)] mt-0.5 line-clamp-1">
                        <HighlightedSnippet text={matchedSnippet} />
                      </div>
                    </div>
                  </div>
                  <ArrowRight
                    size={13}
                    className="text-[var(--nt-subtle)] group-hover:text-[var(--nt-accent)] group-hover:translate-x-0.5 transition-all mt-1 flex-shrink-0"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Quiet Monospace Footer */}
        <div className="px-4 py-2 border-t border-[var(--nt-line)] bg-[var(--nt-sidebar)] flex items-center justify-between text-[11px] text-[var(--nt-subtle)]">
          <div className="flex items-center gap-3">
            <span>
              <span className="kbd-key">↵</span> 跳转首条
            </span>
            <span>
              <span className="kbd-key">ESC</span> 关闭
            </span>
          </div>
          <span className="font-mono-tabular">SyncNote · Command</span>
        </div>
      </div>
    </div>
  );
};
