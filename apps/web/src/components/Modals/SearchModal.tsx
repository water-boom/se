import React, { useState, useEffect, useRef } from 'react';
import { Search, FileText, ArrowRight, X } from 'lucide-react';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export function HighlightedSnippet({ text }: { text: string }) {
  return <>{text.split(/(<em>.*?<\/em>)/gi).map((part, index) =>
    /^<em>/i.test(part) ? <mark key={index} className="bg-yellow-100 text-inherit">{part.slice(4, -5)}</mark> : part)}</>;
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
      apiClient.search(activeWs.id, trimmed).then((backendItems) => {
        if (isCancelled) return;
        if (backendItems) {
          const remoteResults: { doc: ExtendedDocNode; matchedSnippet: string }[] = backendItems.map((item: any) => {
            const foundLocal = kbStore.findDoc(item.docId);
            return {
              doc: foundLocal || ({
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
      }).catch(() => {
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
      className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/40 backdrop-blur-sm animate-in fade-in duration-150 overscroll-contain"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="全局文档搜索"
        className="w-full max-w-xl bg-white rounded-2xl shadow-[0_20px_60px_-15px_rgba(28,63,45,0.22)] border border-[#e2e8e1] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <search className="flex items-center px-4 py-3.5 border-b border-[#e2e8e1] gap-2.5">
          <label htmlFor="global-search-input" className="sr-only">
            搜索文档
          </label>
          <Search size={18} className="text-[#287d67]" aria-hidden="true" />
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
            placeholder="搜索文档标题或正文内容... (Esc 关闭)"
            className="flex-1 bg-transparent text-sm text-[#203d32] outline-none placeholder-[#78867d] font-normal"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭搜索"
            className="p-1 hover:bg-[#e6f0e8] rounded-md text-[#78867d] hover:text-[#203d32] transition-colors duration-150"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </search>

        {/* Results List */}
        <div className="max-h-96 overflow-y-auto p-2">
          {query.trim() === '' ? (
            <div className="py-12 text-center text-xs text-[#78867d]">
              输入关键词检索团队知识库全量文档
            </div>
          ) : results.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#78867d]">
              未找到与 &quot;{query}&quot; 相关的文档
            </div>
          ) : (
            <div className="space-y-1">
              {results.map(({ doc, matchedSnippet }) => (
                <div
                  key={doc.id}
                  onClick={() => {
                    onSelectDoc(doc.id);
                    onClose();
                  }}
                  className="flex items-start justify-between p-2.5 rounded-lg hover:bg-[#e6f0e8] cursor-pointer transition-colors duration-150 group"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <FileText size={16} className="text-[#287d67] mt-0.5 flex-shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#203d32] group-hover:text-[#195a47] truncate">
                        {doc.title || '无标题文档'}
                      </div>
                      <div className="text-[11px] text-[#78867d] mt-0.5 line-clamp-1">
                        <HighlightedSnippet text={matchedSnippet} />
                      </div>
                    </div>
                  </div>
                  <ArrowRight size={14} className="text-[#78867d] group-hover:text-[#195a47] group-hover:translate-x-0.5 transition-all mt-1 flex-shrink-0" />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Hint */}
        <div className="px-4 py-2.5 border-t border-[#e2e8e1] bg-[#f7f9f5] flex items-center justify-between text-[11px] text-[#78867d]">
          <span>提示：按 Enter 直接跳转首条结果</span>
          <span>按 ESC 键退出搜索</span>
        </div>
      </div>
    </div>
  );
};
