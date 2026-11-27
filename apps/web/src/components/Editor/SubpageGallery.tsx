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

  /* Quiet end-of-document child-page trigger without duplicating editor placeholder */
  if (subpages.length === 0) {
    return (
      <div className="mt-8 flex select-none items-center justify-end border-t border-dashed border-line pt-3 text-xs text-ink-subtle">
        <button
          type="button"
          onClick={handleCreateSubpage}
          disabled={isCreating}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors hover:bg-hover hover:text-ink"
        >
          <Plus size={12.5} />
          <span>{isCreating ? '创建中…' : '新建下级子文稿'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mt-10 select-none border-t border-line pt-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-ink-subtle">
          <FolderTree size={13} />
          <span>下级文稿</span>
          <span className="font-mono-tabular">({subpages.length})</span>
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={handleCreateSubpage}
            disabled={isCreating}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-muted transition-colors hover:bg-hover hover:text-ink"
          >
            <Plus size={12.5} />
            <span>新建子页面</span>
          </button>
        )}
      </div>

      <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
        {subpages.map((child) => (
          <button
            key={child.id}
            type="button"
            onClick={() => onSelectDoc?.(child.id)}
            className="group flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-hover"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <DocEmblemIcon
                icon={child.icon}
                size={14}
                className="shrink-0 text-ink-muted transition-colors group-hover:text-accent"
              />
              <span className="truncate text-[13px] font-medium text-ink">
                {child.title || '无标题子文稿'}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2 text-[11px] font-mono-tabular text-ink-subtle">
              <span>{formatRelativeTime(child.updatedAt)}</span>
              <ChevronRight
                size={13}
                className="transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
              />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
