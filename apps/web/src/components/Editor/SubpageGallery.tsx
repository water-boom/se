import React, { useState, useEffect } from 'react';
import {
  FolderTree,
  Plus,
  FileText,
  Clock,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';

export interface SubpageGalleryProps {
  docId: string;
  onSelectDoc?: (docId: string) => void;
  readOnly?: boolean;
}

export const SubpageGallery: React.FC<SubpageGalleryProps> = ({
  docId,
  onSelectDoc,
  readOnly = false,
}) => {
  const [subpages, setSubpages] = useState<ExtendedDocNode[]>([]);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    const updateSubpages = () => {
      const current = kbStore.findDoc(docId);
      setSubpages(current?.children ? [...current.children] : []);
    };

    updateSubpages();
    const unsub = kbStore.subscribe(updateSubpages);
    return () => unsub();
  }, [docId]);

  const handleCreateSubpage = async () => {
    if (readOnly || isCreating) return;
    setIsCreating(true);
    try {
      const newDoc = await kbStore.createDoc(docId, '新建子页面');
      if (onSelectDoc && newDoc?.id) {
        onSelectDoc(newDoc.id);
      }
    } finally {
      setIsCreating(false);
    }
  };

  const formatRelativeTime = (timeStr?: string) => {
    if (!timeStr) return '刚刚';
    try {
      const diff = Date.now() - new Date(timeStr).getTime();
      const mins = Math.floor(diff / 60000);
      if (mins < 1) return '刚刚';
      if (mins < 60) return `${mins} 分钟前`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `${hours} 小时前`;
      const days = Math.floor(hours / 24);
      if (days < 7) return `${days} 天前`;
      return new Date(timeStr).toLocaleDateString();
    } catch {
      return '刚刚';
    }
  };

  if (subpages.length === 0 && readOnly) {
    return null;
  }

  return (
    <div className="mt-8 pt-6 border-t border-[#e9e7e4] select-none">
      {/* Gallery Section Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <FolderTree size={14} className="text-[#787774]" />
          <h4 className="text-xs font-semibold text-[#787774] uppercase tracking-wider">
            子页面与下级资产
          </h4>
          <span className="px-1.5 py-0.2 rounded text-[11px] font-mono bg-[#efedea] text-[#787774] font-medium">
            {subpages.length}
          </span>
        </div>

        {!readOnly && subpages.length > 0 && (
          <button
            type="button"
            onClick={handleCreateSubpage}
            disabled={isCreating}
            className="flex items-center gap-1 text-xs text-[#787774] hover:text-[#37352f] hover:bg-[#efedea] px-2 py-1 rounded transition-colors duration-150"
          >
            <Plus size={13} />
            <span>新建子页面</span>
          </button>
        )}
      </div>

      {/* Subpage Card Grid */}
      {subpages.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
          {subpages.map((child) => {
            const hasGrandchildren = child.children && child.children.length > 0;
            return (
              <div
                key={child.id}
                onClick={() => onSelectDoc?.(child.id)}
                className="group relative bg-white border border-[#e9e7e4] hover:bg-[#efedea] rounded p-3 cursor-pointer transition-colors duration-150 flex flex-col justify-between overflow-hidden shadow-none"
              >
                {/* Optional Cover Top Accent Bar */}
                {child.cover && (
                  <div
                    style={{ background: child.cover }}
                    className="absolute top-0 left-0 right-0 h-1 opacity-90"
                  />
                )}

                <div>
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    {/* Emoji Badge */}
                    <div className="w-7 h-7 rounded bg-[#f7f6f3] border border-[#e9e7e4] flex items-center justify-center text-sm flex-shrink-0">
                      {child.icon || '📄'}
                    </div>

                    {hasGrandchildren && (
                      <span className="text-[10px] text-[#787774] bg-[#f7f6f3] px-1.5 py-0.5 rounded border border-[#e9e7e4] flex items-center gap-0.5 font-mono">
                        <FileText size={10} />
                        {child.children?.length}
                      </span>
                    )}
                  </div>

                  {/* Title */}
                  <h5 className="font-medium text-xs text-[#37352f] truncate mb-1">
                    {child.title || '无标题文档'}
                  </h5>

                  {/* Snippet / Subtitle */}
                  {child.contentMd ? (
                    <p className="text-[11px] text-[#787774] line-clamp-2 leading-relaxed">
                      {child.contentMd.slice(0, 60)}
                    </p>
                  ) : (
                    <p className="text-[11px] text-[#9b9a97] italic">空白文档</p>
                  )}
                </div>

                {/* Footer Info */}
                <div className="flex items-center justify-between text-[10px] text-[#9b9a97] pt-2 border-t border-[#e9e7e4] mt-2">
                  <div className="flex items-center gap-1 font-mono">
                    <Clock size={10} />
                    <span>{formatRelativeTime(child.updatedAt)}</span>
                  </div>
                  <ChevronRight size={12} className="text-[#9b9a97]" />
                </div>
              </div>
            );
          })}

          {/* Quick Create Subpage Card (Appended to Grid) */}
          {!readOnly && (
            <button
              type="button"
              onClick={handleCreateSubpage}
              disabled={isCreating}
              className="border border-dashed border-[#e9e7e4] hover:bg-[#efedea] rounded p-3 flex flex-col items-center justify-center text-center gap-1.5 text-[#787774] hover:text-[#37352f] transition-colors duration-150 min-h-[90px]"
            >
              <div className="w-6 h-6 rounded bg-[#f7f6f3] border border-[#e9e7e4] flex items-center justify-center text-[#787774]">
                <Plus size={13} />
              </div>
              <span className="text-xs font-medium">新建子页面</span>
              <span className="text-[10px] text-[#9b9a97]">挂载下级分支</span>
            </button>
          )}
        </div>
      ) : (
        /* Empty Subpages State with Prompt to Add */
        !readOnly && (
          <div className="bg-[#f7f6f3] border border-[#e9e7e4] rounded p-5 text-center space-y-2">
            <div className="w-7 h-7 rounded bg-white border border-[#e9e7e4] mx-auto flex items-center justify-center text-[#787774]">
              <Sparkles size={13} />
            </div>
            <div>
              <p className="text-xs font-medium text-[#37352f]">当前页面暂无下级子页面</p>
              <p className="text-[11px] text-[#787774] mt-0.5">
                可将此页面作为主题容器，自由创建并聚合多篇子文档
              </p>
            </div>
            <button
              type="button"
              onClick={handleCreateSubpage}
              disabled={isCreating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#e9e7e4] hover:bg-[#efedea] text-xs font-medium text-[#37352f] rounded transition-colors duration-150"
            >
              <Plus size={13} />
              <span>新建第一篇子页面</span>
            </button>
          </div>
        )
      )}
    </div>
  );
};
