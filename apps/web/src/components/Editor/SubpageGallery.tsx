import React, { useState, useEffect, useRef } from 'react';
import { FolderTree, Plus, ChevronRight, Lock, ShieldAlert, LayoutTemplate } from 'lucide-react';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { DocEmblemIcon } from './emblems';
import { Badge } from '../ui';
import { ApiRequestError } from '../../services/apiClient';
import { formatApiErrorMessage } from '../../lib/errorMessage';

export interface SubpageGalleryProps {
  docId: string;
  visibleSubpages?: readonly ExtendedDocNode[];
  onSelectDoc?: (docId: string) => void;
  onOpenTemplates?: () => void;
  readOnly?: boolean;
  canCreateSubpages?: boolean;
}

export const SubpageGallery: React.FC<SubpageGalleryProps> = ({
  docId,
  visibleSubpages,
  onSelectDoc,
  onOpenTemplates,
  readOnly = false,
  canCreateSubpages = !readOnly,
}) => {
  const allowSubpageCreate = Boolean(docId && canCreateSubpages && !readOnly);
  const hasScopedPages = visibleSubpages !== undefined;
  const [localSubpages, setLocalSubpages] = useState<ExtendedDocNode[]>(() => {
    if (hasScopedPages) return [];
    const current = kbStore.findDoc(docId);
    return current?.children ? [...current.children] : [];
  });
  const subpages = visibleSubpages ?? localSubpages;
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const inFlight = useRef<symbol | null>(null);

  useEffect(() => {
    const updateSubpages = () => {
      const current = kbStore.findDoc(docId);
      setLocalSubpages(current?.children ? [...current.children] : []);
    };

    setIsCreating(false);
    setCreateError('');
    if (!hasScopedPages) updateSubpages();
    const unsub = hasScopedPages ? undefined : kbStore.subscribe(updateSubpages);
    return () => {
      inFlight.current = null;
      unsub?.();
    };
  }, [docId, hasScopedPages]);

  const handleCreateSubpage = async () => {
    if (!allowSubpageCreate || inFlight.current) return;
    const request = Symbol(docId);
    inFlight.current = request;
    setCreateError('');
    setIsCreating(true);
    let createdId: string | undefined;
    try {
      const created = await kbStore.createDoc(docId, '新建子页面');
      if (inFlight.current !== request) return;
      createdId = created?.id;
      if (!createdId) setCreateError('未确认创建结果，请刷新目录后重试。');
    } catch (error) {
      if (inFlight.current !== request) return;
      setCreateError(error instanceof ApiRequestError
        ? formatApiErrorMessage(error, '无法新建子章节，请稍后重试。')
        : '未确认创建结果，请检查连接和目录后重试。');
    } finally {
      if (inFlight.current === request) {
        inFlight.current = null;
        setIsCreating(false);
      }
    }
    if (createdId) onSelectDoc?.(createdId);
  };

  const createFeedback = allowSubpageCreate && createError && (
    <p role="alert" className="mt-2 text-xs text-status-danger">{createError}</p>
  );
  const createLabel = (normal: string) => isCreating ? '创建中…' : createError ? '重试新建子章节' : normal;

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
      return new Date(timeStr).toLocaleDateString('zh-CN');
    } catch {
      return '刚刚';
    }
  };

  if (subpages.length === 0 && !allowSubpageCreate) {
    return null;
  }

  /* Compact child-page trigger when no subpages exist yet */
  if (subpages.length === 0) {
    return (
      <div className="mt-8 select-none border-t border-dashed border-line pt-3 text-xs text-ink-subtle">
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onOpenTemplates && (
            <button
              type="button"
              onClick={onOpenTemplates}
              disabled={isCreating}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors hover:bg-hover hover:text-ink [@media(pointer:coarse)]:min-h-10"
            >
              <LayoutTemplate size={12.5} />
              <span>从模板新建子章节</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCreateSubpage}
            disabled={isCreating}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors hover:bg-hover hover:text-ink [@media(pointer:coarse)]:min-h-10"
          >
            <Plus size={12.5} />
            <span>{createLabel('新建下级子章节')}</span>
          </button>
        </div>
        {createFeedback}
      </div>
    );
  }

  return (
    <section aria-label="下级章节目录" className="mt-10 select-none border-t border-line pt-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-ink-subtle">
          <FolderTree size={13} />
          <span>下级章节目录</span>
          <span className="font-mono-tabular">({subpages.length})</span>
        </div>

        {allowSubpageCreate && (
          <div className="flex items-center gap-1.5">
            {onOpenTemplates && (
              <button
                type="button"
                onClick={onOpenTemplates}
                disabled={isCreating}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-muted transition-colors hover:bg-hover hover:text-ink [@media(pointer:coarse)]:min-h-10"
              >
                <LayoutTemplate size={12.5} />
                <span>模板新建</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCreateSubpage}
              disabled={isCreating}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-muted transition-colors hover:bg-hover hover:text-ink [@media(pointer:coarse)]:min-h-10"
            >
              <Plus size={12.5} />
              <span>新建子章节</span>
            </button>
          </div>
        )}
      </div>

      {createFeedback}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {subpages.map((child) => (
          <button
            key={child.id}
            type="button"
            onClick={() => onSelectDoc?.(child.id)}
            className="group flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-left transition-all hover:border-accent-border hover:bg-hover [@media(pointer:coarse)]:min-h-10"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <DocEmblemIcon
                icon={child.icon}
                size={15}
                className="shrink-0 text-ink-muted transition-colors group-hover:text-accent"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-medium text-ink">
                    {child.title || '无标题子章节'}
                  </span>
                  {child.isLocked && (
                    <Badge variant="neutral" className="gap-0.5 px-1.5 py-0 text-[9.5px]">
                      <Lock size={9} />
                      <span>定稿</span>
                    </Badge>
                  )}
                  {child.isRestricted && (
                    <Badge variant="neutral" className="gap-0.5 px-1.5 py-0 text-[9.5px]">
                      <ShieldAlert size={9} />
                      <span>受限</span>
                    </Badge>
                  )}
                </div>
                <span className="mt-0.5 block font-mono-tabular text-[11px] text-ink-subtle">
                  {formatRelativeTime(child.updatedAt)}更新
                  {child.children?.length ? ` · ${child.children.length} 个子项` : ''}
                </span>
              </div>
            </div>
            <ChevronRight
              size={14}
              className="shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
            />
          </button>
        ))}
      </div>
    </section>
  );
};
