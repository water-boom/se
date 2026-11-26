import React, { useState, useEffect } from 'react';
import { FolderTree, Plus, ChevronRight } from 'lucide-react';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { DocEmblemIcon } from './emblems';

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
      const newDoc = await kbStore.createDoc(docId, '新建子文稿');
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

  /* Quiet end-of-document composer bar when there are no child pages yet */
  if (subpages.length === 0) {
    return (
      <div className="mt-8 pt-4 border-t border-dashed border-[var(--nt-line)] flex items-center justify-between gap-3 text-xs text-[var(--nt-subtle)] select-none">
        <span>
          在段落行首输入 <span className="font-mono-tabular text-[var(--nt-muted)]">/</span> 呼出排版指令
        </span>
        <button
          type="button"
          onClick={handleCreateSubpage}
          disabled={isCreating}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)] transition-colors"
        >
          <Plus size={12.5} />
          <span>{isCreating ? '创建中…' : '新建子页面'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mt-10 pt-5 border-t border-[var(--nt-line)] select-none">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2 text-[11px] font-medium text-[var(--nt-subtle)] uppercase tracking-wider">
          <FolderTree size={13} />
          <span>下级文稿</span>
          <span className="font-mono-tabular">({subpages.length})</span>
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={handleCreateSubpage}
            disabled={isCreating}
            className="flex items-center gap-1 text-xs text-[var(--nt-muted)] hover:text-[var(--nt-ink)] hover:bg-[var(--nt-hover)] px-2 py-1 rounded-[5px] transition-colors"
          >
            <Plus size={12.5} />
            <span>新建子页面</span>
          </button>
        )}
      </div>

      <div className="divide-y divide-[var(--nt-line)] border border-[var(--nt-line)] rounded-[8px] bg-[var(--nt-surface)] overflow-hidden">
        {subpages.map((child) => (
          <button
            key={child.id}
            type="button"
            onClick={() => onSelectDoc?.(child.id)}
            className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-[var(--nt-hover)] transition-colors group"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <DocEmblemIcon
                icon={child.icon}
                size={14}
                className="text-[var(--nt-muted)] group-hover:text-[var(--nt-accent)] flex-shrink-0 transition-colors"
              />
              <span className="text-[13px] font-medium text-[var(--nt-ink)] truncate">
                {child.title || '无标题文稿'}
              </span>
              {child.children && child.children.length > 0 && (
                <span className="text-[10.5px] font-mono-tabular text-[var(--nt-subtle)]">
                  +{child.children.length}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-shrink-0 text-[11px] font-mono-tabular text-[var(--nt-subtle)]">
              <span>{formatRelativeTime(child.updatedAt)}</span>
              <ChevronRight size={13} className="opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
