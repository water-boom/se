import React from 'react';

export interface SlashCommandItem {
  id: string;
  category: string;
  label: string;
  keywords: string[];
  icon: React.ReactNode;
  action: () => void;
}

export interface SlashMenuProps {
  commands: SlashCommandItem[];
  selectedIndex: number;
  position: { top: number; left: number };
  query: string;
  onSelect: (action: () => void) => void;
  onHoverIndex: (index: number) => void;
}

export const SlashMenu: React.FC<SlashMenuProps> = ({
  commands,
  selectedIndex,
  position,
  query,
  onSelect,
  onHoverIndex,
}) => {
  return (
    <div
      role="menu"
      aria-label="快捷插入菜单"
      style={{
        position: 'fixed',
        top: `${position.top}px`,
        left: `${position.left}px`,
        zIndex: 60,
      }}
      className="nt-popover w-64 backdrop-blur-md py-1.5 overflow-hidden text-xs animate-in fade-in zoom-in-95 duration-100 max-h-[360px] overflow-y-auto select-none"
    >
      {query ? (
        <div className="px-3 py-1.5 text-[11px] text-[var(--nt-muted)] bg-[var(--nt-surface)] border-b border-[var(--nt-line)] flex items-center justify-between font-medium">
          <span>
            检索指令: <strong className="text-[var(--nt-ink)] font-mono">/{query}</strong>
          </span>
          <span className="font-mono text-[10px] text-[var(--nt-subtle)]">{commands.length} 项</span>
        </div>
      ) : (
        <div className="px-3 py-1 text-[11px] font-semibold text-[var(--nt-subtle)] uppercase tracking-wider">
          快捷块指令
        </div>
      )}

      {commands.length === 0 ? (
        <div className="px-3 py-5 text-center text-xs text-[var(--nt-subtle)]">未找到匹配块指令</div>
      ) : (
        commands.map((cmd, idx) => {
          const isSelected = selectedIndex === idx;
          return (
            <button
              key={cmd.id}
              type="button"
              onClick={() => onSelect(cmd.action)}
              onMouseEnter={() => onHoverIndex(idx)}
              className={`w-full px-3 py-1.5 text-left flex items-center gap-2.5 transition-colors group ${
                isSelected
                  ? 'bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] font-medium'
                  : 'hover:bg-[var(--nt-hover)] text-[var(--nt-ink)]'
              }`}
            >
              <div
                className={`w-6 h-6 rounded-md flex items-center justify-center flex-shrink-0 transition-colors ${
                  isSelected
                    ? 'bg-[var(--nt-accent-soft)] text-[var(--nt-accent)]'
                    : 'bg-[var(--nt-surface)] text-[var(--nt-muted)]'
                }`}
              >
                {cmd.icon}
              </div>
              <span className="flex-1 truncate">{cmd.label}</span>
            </button>
          );
        })
      )}
    </div>
  );
};
