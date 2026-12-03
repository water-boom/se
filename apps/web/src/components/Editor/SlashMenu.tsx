import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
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

export type SlashAnchor = Pick<DOMRect, 'top' | 'bottom' | 'left'> | HTMLElement;

export interface SlashMenuProps {
  commands: SlashCommandItem[];
  selectedIndex: number;
  activeSubIndex: number | null;
  position: SlashAnchor;
  query: string;
  title?: string;
  onSelect: (action: () => void) => void;
  onDismiss: () => void;
  onHoverIndex: (index: number) => void;
  onHoverSubIndex: (subIndex: number | null) => void;
}

export const SlashMenu: React.FC<SlashMenuProps> = ({
  commands,
  selectedIndex,
  activeSubIndex,
  position,
  query,
  title,
  onSelect,
  onDismiss,
  onHoverIndex,
  onHoverSubIndex,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const [placement, setPlacement] = useState<{ top: number; left: number; maxHeight: number }>();
  const activeItem = commands[selectedIndex];
  const subCommands = activeItem?.children;
  const showSubmenu = activeSubIndex !== null && !!subCommands?.length;
  const options = showSubmenu ? subCommands : commands;
  const activeIndex = showSubmenu ? activeSubIndex : selectedIndex;

  useLayoutEffect(() => {
    const place = (event?: Event) => {
      const menu = menuRef.current;
      if (!menu || (event?.target instanceof Node && menu.contains(event.target))) return;
      const anchor = position instanceof HTMLElement ? position.getBoundingClientRect() : position;
      const gutter = 10;
      const viewportHeight = window.innerHeight;
      const top = Math.max(gutter, Math.min(anchor.top, viewportHeight - gutter));
      const bottom = Math.max(gutter, Math.min(anchor.bottom, viewportHeight - gutter));
      const above = Math.max(0, top - gutter * 2);
      const below = Math.max(0, viewportHeight - bottom - gutter * 2);
      const height = Math.min(420, menu.firstElementChild?.scrollHeight ?? 0);
      const openAbove = below < height && above > below;
      const maxHeight = Math.min(420, Math.max(above, below));
      setPlacement({
        top: Math.max(gutter, openAbove ? top - gutter - Math.min(height, maxHeight) : bottom + gutter),
        left: Math.max(gutter, Math.min(anchor.left, window.innerWidth - menu.offsetWidth - gutter)),
        maxHeight: openAbove ? Math.min(420, above) : Math.min(420, below),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [position, options, showSubmenu]);

  const isPlaced = Boolean(placement);
  useEffect(() => {
    if (isPlaced && position instanceof HTMLElement) menuRef.current?.focus({ preventScroll: true });
  }, [isPlaced, position]);

  useEffect(() => {
    const menu = menuRef.current;
    const active = menu?.querySelector('[data-active-option="true"]');
    if (!(menu && active)) return;
    const bounds = menu.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.top < bounds.top + 36) menu.scrollTop += row.top - bounds.top - 36;
    if (row.bottom > bounds.bottom) menu.scrollTop += row.bottom - bounds.bottom;
  }, [activeIndex, showSubmenu]);

  useEffect(() => {
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) onDismiss();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      if (showSubmenu) onHoverSubIndex(null);
      else {
        onDismiss();
        if (position instanceof HTMLElement && position.isConnected) position.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [onDismiss, onHoverSubIndex, position, showSubmenu]);

  const chooseOption = (option: SlashCommandItem, index: number) => {
    if (option.children?.length) {
      onHoverIndex(index);
      onHoverSubIndex(0);
    } else if (option.action) {
      onSelect(option.action);
    }
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-activedescendant={options[activeIndex ?? -1] ? `${menuId}-${activeIndex}` : undefined}
      aria-label={showSubmenu ? activeItem.label : (title ?? '快捷插入菜单')}
      data-slash-menu="true"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229 || !options.length) return;
        if (!event.currentTarget.contains(event.target as Node)) return;
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const next = ((activeIndex ?? 0) + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length;
          if (showSubmenu) onHoverSubIndex(next);
          else onHoverIndex(next);
        } else if (event.key === 'Enter' || event.key === 'ArrowRight') {
          const index = activeIndex ?? 0;
          const option = options[index];
          if (!option || (event.key === 'ArrowRight' && !option.children?.length)) return;
          event.preventDefault();
          chooseOption(option, index);
        } else if (event.key === 'ArrowLeft' && showSubmenu) {
          event.preventDefault();
          onHoverSubIndex(null);
        }
      }}
      onMouseDown={(event) => {
        if (event.target instanceof Element && event.target.closest('button')) event.preventDefault();
      }}
      style={{
        position: 'fixed',
        top: placement?.top ?? 0,
        left: placement?.left ?? 0,
        maxHeight: placement?.maxHeight,
        visibility: placement ? 'visible' : 'hidden',
      }}
      className="nt-popover z-[60] w-[278px] max-w-[calc(100vw-20px)] select-none overflow-y-auto overscroll-contain text-xs outline-none"
    >
      <div>
        <div className="sticky top-0 z-10 flex min-h-9 items-center justify-between gap-2 border-b border-line bg-[var(--nt-popover)] px-3 text-ink-muted">
          {showSubmenu ? (
            <button type="button" onClick={() => onHoverSubIndex(null)} className="flex items-center gap-1 rounded px-1 py-1 hover:bg-hover">
              <ChevronLeft size={13} /> {activeItem.label}
            </button>
          ) : (
            <span className="font-medium">{query ? `搜索 /${query}` : (title ?? '插入内容')}</span>
          )}
          {query && <span className="text-[10px] text-ink-subtle">{commands.length} 项</span>}
        </div>
        <div className="space-y-0.5 p-1">
          {options.length === 0 && <div className="px-3 py-4 text-center text-ink-subtle">未找到匹配项</div>}
          {options.map((command, index) => (
            <button
              key={command.id}
              id={`${menuId}-${index}`}
              type="button"
              role="menuitem"
              onMouseEnter={() => showSubmenu ? onHoverSubIndex(index) : onHoverIndex(index)}
              data-active-option={index === activeIndex}
              onClick={() => chooseOption(command, index)}
              className={cn(
                'flex min-h-8 w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left',
                index === activeIndex ? 'bg-accent-soft text-accent' : 'text-ink hover:bg-hover',
              )}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line bg-surface">
                {command.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{command.label}</span>
                {command.hint && <span className="block text-[10px] text-ink-subtle">{command.hint}</span>}
              </span>
              {!!command.children?.length && <ChevronRight size={12} className="shrink-0 text-ink-subtle" />}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
};
