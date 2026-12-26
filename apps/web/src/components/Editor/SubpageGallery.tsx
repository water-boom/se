import React, { useState, useEffect, useRef, useId } from 'react';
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
  onCreateSubpage?: () => void | Promise<void>;
  onOpenTemplates?: () => void;
  readOnly?: boolean;
  canCreateSubpages?: boolean;
}

export const SubpageGallery: React.FC<SubpageGalleryProps> = ({
  docId,
  visibleSubpages,
  onSelectDoc,
  onCreateSubpage,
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
  const [collapsed, setCollapsed] = useState(false);
  const [createError, setCreateError] = useState('');
  const inFlight = useRef<symbol | null>(null);
  const listId = useId();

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
    if (onCreateSubpage) {
      await onCreateSubpage();
      return;
    }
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

  if (subpages.length === 0) {
    return null;
  }

  return (
    <section aria-label="下级章节目录" className="mt-8 select-none border-t border-line pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-expanded={!collapsed}
          aria-controls={listId}
          className="inline-flex min-h-7 items-center gap-1.5 rounded px-1 py-0.5 text-[11px] font-medium text-ink-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <ChevronRight
            size={12}
            className={`transition-transform ${collapsed ? '' : 'rotate-90'}`}
            aria-hidden="true"
          />
          <FolderTree size={12} aria-hidden="true" />
          <span>下级章节</span>
          <span className="font-mono-tabular text-ink-subtle">{subpages.length}</span>
        </button>

        {allowSubpageCreate && (
          <div className="flex items-center gap-0.5">
            {onOpenTemplates && (
              <button
                type="button"
                onClick={onOpenTemplates}
                disabled={isCreating}
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-ink-muted transition-colors hover:bg-hover hover:text-ink [@media(pointer:coarse)]:min-h-10"
              >
                <LayoutTemplate size={11} aria-hidden="true" />
                <span>模板新建</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCreateSubpage}
              disabled={isCreating}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-ink-muted transition-colors hover:bg-hover hover:text-ink [@media(pointer:coarse)]:min-h-10"
            >
              <Plus size={11} aria-hidden="true" />
              <span>{isCreating ? '创建中…' : createError ? '重试新建子章节' : '新建子章节'}</span>
            </button>
          </div>
        )}
      </div>

      {createFeedback}

      {!collapsed && (
        <ul id={listId} className="mt-1 divide-y divide-line/70">
          {subpages.map((child) => (
            <li key={child.id}>
              <button
                type="button"
                onClick={() => onSelectDoc?.(child.id)}
                className="group flex w-full items-center gap-2 px-1 py-1.5 text-left text-xs transition-colors hover:bg-hover [@media(pointer:coarse)]:min-h-10"
              >
                <DocEmblemIcon
                  icon={child.icon}
                  size={13}
                  className="shrink-0 text-ink-subtle transition-colors group-hover:text-accent"
                />
                <span className="min-w-0 flex-1 truncate font-medium text-ink">
                  {child.title || '无标题子章节'}
                </span>
                {child.isLocked && (
                  <Badge variant="neutral" className="gap-0.5 px-1.5 py-0 text-[9.5px]">
                    <Lock size={9} aria-hidden="true" />
                    <span>定稿</span>
                  </Badge>
                )}
                {child.isRestricted && (
                  <Badge variant="neutral" className="gap-0.5 px-1.5 py-0 text-[9.5px]">
                    <ShieldAlert size={9} aria-hidden="true" />
                    <span>受限</span>
                  </Badge>
                )}
                <span className="hidden shrink-0 font-mono-tabular text-[10.5px] text-ink-subtle sm:inline">
                  {formatRelativeTime(child.updatedAt)}
                  {child.children?.length ? ` · ${child.children.length} 子项` : ''}
                </span>
                <ChevronRight
                  size={12}
                  className="shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                  aria-hidden="true"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
