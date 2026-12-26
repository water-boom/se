import React, { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useEditorState } from '@tiptap/react';
import { ChevronDown, Highlighter } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '../ui';
import {
  HIGHLIGHT_PALETTE,
  isSemanticHighlightColor,
  type HighlightColorKey,
} from './extensions/HighlightExtension';

let lastUsedHighlightColor: HighlightColorKey = 'clay';

export function getLastUsedHighlightColor(): HighlightColorKey {
  return lastUsedHighlightColor;
}

export function setLastUsedHighlightColor(color: HighlightColorKey): void {
  lastUsedHighlightColor = color;
}

export interface HighlightPickerProps {
  editor: Editor;
  variant?: 'toolbar' | 'bubble';
}

export const HighlightPicker: React.FC<HighlightPickerProps> = ({
  editor,
  variant = 'toolbar',
}) => {
  const { isActive, activeKey } = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      if (!ed) return { isActive: false, activeKey: null as HighlightColorKey | null };
      const color = ed.getAttributes('highlight')?.color;
      return {
        isActive: ed.isActive('highlight'),
        activeKey: isSemanticHighlightColor(color) ? (color as HighlightColorKey) : null,
      };
    },
  });
  const [open, setOpen] = useState(false);
  const currentKey = activeKey ?? getLastUsedHighlightColor();

  const toolbarActive = 'bg-[var(--nt-active)] font-semibold text-[var(--nt-ink)]';
  const toolbarIdle = 'hover:bg-[var(--nt-hover)] text-[var(--nt-muted)]';
  const bubbleActive = 'bg-accent-soft font-medium text-accent';
  const bubbleIdle = 'text-ink-muted hover:bg-hover hover:text-ink';

  const mainButtonClass =
    variant === 'bubble'
      ? cn(
          'inline-flex h-7 min-w-[28px] items-center justify-center rounded-md px-1.5 transition-colors',
          isActive ? bubbleActive : bubbleIdle,
        )
      : cn('p-1 rounded transition-colors', isActive ? toolbarActive : toolbarIdle);

  const chevronClass =
    variant === 'bubble'
      ? cn(
          'inline-flex h-7 w-4 items-center justify-center rounded-md transition-colors',
          isActive ? bubbleActive : bubbleIdle,
        )
      : cn(
          'inline-flex h-[23px] w-4 items-center justify-center rounded transition-colors',
          isActive ? toolbarActive : toolbarIdle,
        );

  const applyMain = () => {
    if (isActive && !activeKey) {
      editor.chain().focus().unsetHighlight().run();
      return;
    }
    setLastUsedHighlightColor(currentKey);
    editor.chain().focus().toggleHighlight({ color: currentKey }).run();
  };

  const applyColor = (key: HighlightColorKey) => {
    setLastUsedHighlightColor(key);
    editor.chain().focus().setHighlight({ color: key }).run();
    setOpen(false);
  };

  const clearHighlight = () => {
    editor.chain().focus().unsetHighlight().run();
    setOpen(false);
  };

  return (
    <div
      className={cn(
        'inline-flex items-center',
        variant === 'bubble' ? 'gap-0 rounded-md' : 'gap-0.5',
      )}
    >
      <button
        type="button"
        onClick={applyMain}
        aria-pressed={isActive}
        aria-label="文字高亮"
        title="文字高亮"
        className={mainButtonClass}
      >
        <Highlighter size={variant === 'bubble' ? 13 : 15} aria-hidden="true" />
      </button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="选择高亮颜色"
            title="选择高亮颜色"
            className={chevronClass}
          >
            <ChevronDown size={10} aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          className="z-[80] w-52 space-y-2 p-2"
        >
          <div className="px-1 text-[11px] font-medium text-ink-muted">高亮颜色</div>
          <div className="grid grid-cols-2 gap-1">
            {HIGHLIGHT_PALETTE.map((item) => {
              const pressed = Boolean(isActive && activeKey === item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-label={item.label}
                  aria-pressed={pressed}
                  title={item.label}
                  onClick={() => applyColor(item.key)}
                  className={cn(
                    'flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs transition-colors',
                    pressed
                      ? 'border-accent-border bg-accent-soft font-medium text-ink'
                      : 'border-line bg-surface text-ink-muted hover:bg-hover hover:text-ink',
                  )}
                >
                  <span
                    className="nt-highlight-swatch"
                    data-highlight-color={item.key}
                    aria-hidden="true"
                  />
                  <span>{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={clearHighlight}
            disabled={!isActive}
            aria-label="清除高亮"
            title="清除高亮"
            className="flex w-full items-center justify-center rounded-md border border-line px-2 py-1.5 text-xs text-ink-muted transition-colors hover:bg-hover hover:text-ink disabled:opacity-45"
          >
            清除高亮
          </button>
        </PopoverContent>
      </Popover>
    </div>
  );
};
