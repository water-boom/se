import { RefObject, useId } from 'react';
import { ChevronDown, ChevronRight, FolderTree, Lock, Search, X } from 'lucide-react';
import { DocEmblemIcon } from '../Editor/emblems';
import { Button, Dialog, DialogContent, DialogTitle, Input } from '../ui';
import type { ShareTreeBranch } from './shareReaderHelpers';

export interface ShareTreeListProps {
  branches: ShareTreeBranch[];
  activeDocId: string;
  expandedIds: Set<string>;
  forceExpandAll: boolean;
  onToggleExpand: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  regionPrefix: string;
}

export function ShareTreeList({
  branches,
  activeDocId,
  expandedIds,
  forceExpandAll,
  onToggleExpand,
  onSelectNode,
  regionPrefix,
}: ShareTreeListProps) {
  return (
    <ul className="space-y-0.5">
      {branches.map((branch) => {
        const hasChildren = branch.children.length > 0;
        const isExpanded = forceExpandAll || expandedIds.has(branch.id);
        const isActive = branch.id === activeDocId;
        const childRegionId = `${regionPrefix}-branch-${branch.id}`;

        return (
          <li key={branch.id}>
            <div className="flex items-center gap-0.5">
              {hasChildren ? (
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-controls={childRegionId}
                  aria-label={`${isExpanded ? '收起' : '展开'} ${branch.title || '章节'}`}
                  onClick={() => onToggleExpand(branch.id)}
                  disabled={forceExpandAll}
                  className="flex h-8 w-6 shrink-0 items-center justify-center rounded text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]"
                >
                  {isExpanded ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
                </button>
              ) : (
                <span className="h-6 w-5 shrink-0" aria-hidden="true" />
              )}

              <button
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectNode(branch.id)}
                className={`group flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-r-md border-l-2 px-2 py-1.5 text-left text-[13px] transition-colors ${
                  isActive
                    ? 'border-[var(--nt-accent)] bg-[var(--nt-accent-soft)] font-semibold text-[var(--nt-ink)]'
                    : 'border-transparent text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]'
                }`}
              >
                <DocEmblemIcon icon={branch.icon} size={13} className="shrink-0 opacity-80" />
                <span className="min-w-0 flex-1 line-clamp-2 [overflow-wrap:anywhere]" title={branch.title}>
                  {branch.title || '无标题章节'}
                </span>
                {branch.isLocked && (
                  <Lock size={13} className="shrink-0 text-ink-muted" aria-label="已定稿" />
                )}
              </button>
            </div>

            {hasChildren && isExpanded && (
              <div id={childRegionId} className={branch.depth < 5 ? 'ml-3.5 border-l border-line pl-0.5' : ''}>
                <ShareTreeList
                  branches={branch.children}
                  activeDocId={activeDocId}
                  expandedIds={expandedIds}
                  forceExpandAll={forceExpandAll}
                  onToggleExpand={onToggleExpand}
                  onSelectNode={onSelectNode}
                  regionPrefix={regionPrefix}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface ShareTreeBrowserProps {
  mobile: boolean;
  activeDocId: string;
  filteredTreeBranches: ShareTreeBranch[];
  treeSearch: string;
  expandedIds: Set<string>;
  onTreeSearchChange: (value: string) => void;
  onToggleExpand: (nodeId: string) => void;
  onSelectChapter: (docId: string) => void;
}

function ShareTreeBrowser({
  mobile,
  activeDocId,
  filteredTreeBranches,
  treeSearch,
  expandedIds,
  onTreeSearchChange,
  onToggleExpand,
  onSelectChapter,
}: ShareTreeBrowserProps) {
  const inputId = useId();
  return (
    <>
      <div className="relative my-3">
        <label className="sr-only" htmlFor={inputId}>筛选站点章节</label>
        <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
        <Input
          id={inputId}
          type="search"
          autoCorrect="off"
          spellCheck={false}
          value={treeSearch}
          className="h-10 pl-9 lg:h-9"
          onChange={(event) => onTreeSearchChange(event.target.value)}
          placeholder="查找章节标题"
        />
      </div>
      <nav
        aria-label={mobile ? '移动端章节目录' : '帮助中心章节目录'}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1"
      >
        {filteredTreeBranches.length ? (
          <ShareTreeList
            branches={filteredTreeBranches}
            activeDocId={activeDocId}
            expandedIds={expandedIds}
            forceExpandAll={Boolean(treeSearch.trim())}
            onToggleExpand={onToggleExpand}
            onSelectNode={onSelectChapter}
            regionPrefix={mobile ? 'mobile-tree' : 'desktop-tree'}
          />
        ) : (
          <div className="py-5 text-center text-[13px] text-ink-muted">
            <p>没有匹配的章节。</p>
            <Button variant="ghost" onClick={() => onTreeSearchChange('')}>清除筛选</Button>
          </div>
        )}
      </nav>
    </>
  );
}

export interface ShareChapterSidebarProps {
  activeDocId: string;
  chapterCount: number;
  filteredTreeBranches: ShareTreeBranch[];
  treeSearch: string;
  expandedIds: Set<string>;
  onTreeSearchChange: (value: string) => void;
  onToggleExpand: (nodeId: string) => void;
  onSelectChapter: (docId: string) => void;
}

export function ShareChapterSidebar(props: ShareChapterSidebarProps) {
  return (
    <aside aria-label="帮助中心目录栏" className="nt-reader-navigation print:hidden">
      <header className="flex items-center gap-2 pl-1 text-[13px] font-semibold">
        <FolderTree size={16} className="text-accent" aria-hidden="true" />
        站点章节目录
        <span className="ml-auto text-xs font-normal tabular-nums text-ink-muted">{props.chapterCount} 篇</span>
      </header>
      <ShareTreeBrowser mobile={false} {...props} />
    </aside>
  );
}

export interface ShareMobileNavDialogProps extends ShareChapterSidebarProps {
  open: boolean;
  menuTriggerRef: RefObject<HTMLButtonElement>;
  onOpenChange: (open: boolean) => void;
}

export function ShareMobileNavDialog({
  open,
  menuTriggerRef,
  onOpenChange,
  activeDocId,
  filteredTreeBranches,
  treeSearch,
  expandedIds,
  onTreeSearchChange,
  onToggleExpand,
  onSelectChapter,
}: ShareMobileNavDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="left-0 top-0 flex h-dvh w-[min(23rem,88dvw)] max-w-none translate-x-0 translate-y-0 flex-col rounded-none p-4"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          menuTriggerRef.current?.focus();
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <FolderTree size={16} aria-hidden="true" className="text-accent" />站点章节目录
          </DialogTitle>
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11"
            aria-label="关闭章节目录"
            onClick={() => onOpenChange(false)}
          >
            <X size={17} aria-hidden="true" />
          </Button>
        </div>
        <ShareTreeBrowser
          mobile={true}
          activeDocId={activeDocId}
          filteredTreeBranches={filteredTreeBranches}
          treeSearch={treeSearch}
          expandedIds={expandedIds}
          onTreeSearchChange={onTreeSearchChange}
          onToggleExpand={onToggleExpand}
          onSelectChapter={onSelectChapter}
        />
      </DialogContent>
    </Dialog>
  );
}
