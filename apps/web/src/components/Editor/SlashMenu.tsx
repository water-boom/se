import React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface SlashCommandItem {
  id: string;
  category: string;
  label: string;
  hint?: string;
  keywords: string[];
  icon: React.ReactNode;
  action?: () => void;
  children?: SlashCommandItem[];
}

export interface SlashMenuProps {
  commands: SlashCommandItem[];
  selectedIndex: number;
  activeSubIndex: number | null;
  position: { top: number; left: number };
  query: string;
  onSelect: (action: () => void) => void;
  onHoverIndex: (index: number) => void;
  onHoverSubIndex: (subIndex: number | null) => void;
}

export const SlashMenu: React.FC<SlashMenuProps> = ({
  commands,
  selectedIndex,
  activeSubIndex,
  position,
  query,
  onSelect,
  onHoverIndex,
  onHoverSubIndex,
}) => {
  const activeItem = commands[selectedIndex];
  const subCommands = activeItem?.children || [];
  const showSubmenu = activeSubIndex !== null && subCommands.length > 0;
  const openSubLeft =
    typeof window !== 'undefined' && position.left + 272 + 216 > window.innerWidth;

  return (
    <div
      role="menu"
      aria-label="快捷插入菜单"
      data-slash-menu="true"
      onMouseDown={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        top: `${position.top}px`,
        left: `${position.left}px`,
        zIndex: 60,
      }}
      className="relative select-none text-xs"
    >
      <div className="nt-popover w-[268px] max-w-[85vw] overflow-hidden">
        {query ? (
          <div className="flex items-center justify-between border-b border-line bg-surface px-3 py-1.5 font-medium text-ink-muted">
            <span>
              检索指令：<strong className="font-mono text-ink">/{query}</strong>
            </span>
            <span className="font-mono-tabular text-[10px] text-ink-subtle">
              {commands.length} 项
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-ink-subtle">
            <span>插入排版块</span>
            <span className="text-[10px] font-normal normal-case tracking-normal">
              {subCommands.length > 0 ? '→ 展开子项' : 'Enter 插入'}
            </span>
          </div>
        )}

        <div className="max-h-[min(420px,72vh)] overflow-y-auto p-1">
          {commands.length === 0 ? (
            <div className="px-3 py-5 text-center text-xs text-ink-subtle">未找到匹配块指令</div>
          ) : (
            commands.map((cmd, idx) => {
              const isSelected = selectedIndex === idx;
              const hasChildren = Boolean(cmd.children && cmd.children.length > 0);
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onMouseEnter={() => {
                    onHoverIndex(idx);
                    onHoverSubIndex(hasChildren ? 0 : null);
                  }}
                  onClick={() => {
                    if (hasChildren) {
                      onHoverIndex(idx);
                      onHoverSubIndex(activeSubIndex !== null && isSelected ? null : 0);
                    } else if (cmd.action) {
                      onSelect(cmd.action);
                    }
                  }}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors',
                    isSelected
                      ? 'bg-accent-soft font-medium text-accent'
                      : 'text-ink hover:bg-hover',
                  )}
                >
                  <div
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors',
                      isSelected
                        ? 'border-accent-border bg-accent-soft text-accent'
                        : 'border-line bg-surface text-ink-muted',
                    )}
                  >
                    {cmd.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{cmd.label}</div>
                    {cmd.hint && (
                      <div className="truncate text-[10px] font-normal text-ink-subtle">
                        {cmd.hint}
                      </div>
                    )}
                  </div>
                  {hasChildren && (
                    <ChevronRight
                      size={12}
                      className={cn('shrink-0', isSelected ? 'text-accent' : 'text-ink-subtle')}
                    />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Nested Level-2 Submenu */}
      {showSubmenu && (
        <div
          role="menu"
          aria-label={`${activeItem.label}二级选项`}
          data-slash-menu="true"
          style={{
            position: 'absolute',
            top: `${Math.min(200, Math.max(28, selectedIndex * 34))}px`,
            ...(openSubLeft ? { right: 'calc(100% + 6px)' } : { left: 'calc(100% + 6px)' }),
          }}
          className="nt-popover w-52 overflow-hidden p-1 shadow-float"
        >
          <div className="border-b border-line px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-ink-subtle">
            {activeItem.label} · 二级选项
          </div>
          <div className="mt-0.5 space-y-0.5">
            {subCommands.map((sub, subIdx) => {
              const subSelected = activeSubIndex === subIdx;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onMouseEnter={() => onHoverSubIndex(subIdx)}
                  onClick={() => sub.action && onSelect(sub.action)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors',
                    subSelected
                      ? 'bg-accent-soft font-medium text-accent'
                      : 'text-ink hover:bg-hover',
                  )}
                >
                  <div
                    className={cn(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors',
                      subSelected
                        ? 'border-accent-border bg-accent-soft text-accent'
                        : 'border-line bg-surface text-ink-muted',
                    )}
                  >
                    {sub.icon}
                  </div>
                  <span className="truncate">{sub.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
