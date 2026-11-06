import React, { useState, useEffect, useRef } from 'react';
import { Search, FileText, ArrowRight, X } from 'lucide-react';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';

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
    setResults(localResults);

    const activeWs = kbStore.getActiveWorkspace();
    if (activeWs?.id) {
      apiClient.search(activeWs.id, trimmed).then((backendItems) => {
        if (isCancelled) return;
        if (backendItems && backendItems.length > 0) {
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
              matchedSnippet: item.matchedSnippet || item.title,
            };
          });

          // Merge unique by doc.id
          const seen = new Set(remoteResults.map((r) => r.doc.id));
          for (const lr of localResults) {
            if (!seen.has(lr.doc.id)) {
              remoteResults.push(lr);
              seen.add(lr.doc.id);
            }
          }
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
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/40 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="w-full max-w-xl bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center px-4 py-3 border-b border-gray-200 gap-2">
          <Search size={18} className="text-gray-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && results.length > 0) {
                onSelectDoc(results[0].doc.id);
                onClose();
              }
            }}
            placeholder="搜索文档标题或正文内容... (Esc 关闭)"
            className="flex-1 bg-transparent text-sm text-gray-900 outline-none placeholder-gray-400"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-gray-100 rounded text-gray-400 hover:text-gray-600"
          >
            <X size={16} />
          </button>
        </div>

        {/* Results List */}
        <div className="max-h-96 overflow-y-auto p-2">
          {query.trim() === '' ? (
            <div className="py-12 text-center text-xs text-gray-400">
              输入关键词检索团队知识库全量文档
            </div>
          ) : results.length === 0 ? (
            <div className="py-12 text-center text-xs text-gray-400">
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
                  className="flex items-start justify-between p-2.5 rounded-lg hover:bg-blue-50/80 cursor-pointer transition-colors group"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <FileText size={16} className="text-blue-500 mt-0.5 flex-shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-gray-900 group-hover:text-blue-600 truncate">
                        {doc.title}
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5 line-clamp-1">
                        {matchedSnippet}
                      </div>
                    </div>
                  </div>
                  <ArrowRight size={14} className="text-gray-300 group-hover:text-blue-500 mt-1" />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Hint */}
        <div className="px-4 py-2 border-t border-gray-100 bg-gray-50 flex items-center justify-between text-[11px] text-gray-400">
          <span>提示：按 Enter 直接跳转首条结果</span>
          <span>按 ESC 键退出搜索</span>
        </div>
      </div>
    </div>
  );
};
