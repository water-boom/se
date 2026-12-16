import React, { useCallback, useMemo } from 'react';
import { Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { NodeSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Highlighter,
  Code,
  SquareCode,
  Quote,
  MessageSquare,
} from 'lucide-react';
import { Separator, Tooltip, TooltipTrigger, TooltipContent } from '../ui';
import { cn } from '../../lib/utils';

export interface BubbleToolbarProps {
  editor: Editor;
  readOnly?: boolean;
  onStartInlineComment: (e: React.MouseEvent) => void;
}

export const BubbleToolbar: React.FC<BubbleToolbarProps> = ({
  editor,
  readOnly = false,
  onStartInlineComment,
}) => {
  const menuOptions = useMemo(
    () => ({
      placement: 'top' as const,
      offset: 8,
      strategy: 'fixed' as const,
    }),
    [],
  );

  const shouldShowMenu = useCallback(
    ({ editor: ed, state, from, to }: any) => {
      if (readOnly || !ed.isEditable) return false;
      if (from === to) return false;
      if (state.selection instanceof NodeSelection || state.selection instanceof CellSelection) return false;
      if (ed.isActive('codeBlock') || ed.isActive('bitable')) return false;
      return true;
    },
    [readOnly],
  );

  const getAppendTo = useCallback(() => document.body, []);

  const pillClass = (active: boolean) =>
    cn(
      'inline-flex h-7 min-w-[28px] items-center justify-center rounded-md px-1.5 transition-colors',
      active
        ? 'bg-accent-soft font-medium text-accent'
        : 'text-ink-muted hover:bg-hover hover:text-ink',
    );

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="syncnoteBubbleToolbar"
      updateDelay={60}
      resizeDelay={60}
      appendTo={getAppendTo}
      options={menuOptions}
      shouldShow={shouldShowMenu}
      className="syncnote-bubble-toolbar nt-popover z-50 flex select-none items-center gap-0.5 px-1.5 py-1 text-xs"
    >
      <div
        role="toolbar"
        aria-label="选中文字操作"
        onMouseDown={(e) => e.preventDefault()}
        className="flex items-center gap-0.5"
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleBold().run()}
              aria-pressed={editor.isActive('bold')}
              aria-label="加粗"
              className={pillClass(editor.isActive('bold'))}
            >
              <Bold size={13} strokeWidth={2.2} />
            </button>
          </TooltipTrigger>
          <TooltipContent>加粗 (Ctrl+B)</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleItalic().run()}
              aria-pressed={editor.isActive('italic')}
              aria-label="斜体"
              className={pillClass(editor.isActive('italic'))}
            >
              <Italic size={13} />
            </button>
          </TooltipTrigger>
          <TooltipContent>斜体 (Ctrl+I)</TooltipContent>
        </Tooltip>

            <button type="button" title="下划线" aria-label="下划线"
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              aria-pressed={editor.isActive('underline')}
              className={pillClass(editor.isActive('underline'))}>
              <Underline size={14} />
            </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleStrike().run()}
              aria-pressed={editor.isActive('strike')}
              aria-label="删除线"
              className={pillClass(editor.isActive('strike'))}
            >
              <Strikethrough size={13} />
            </button>
          </TooltipTrigger>
          <TooltipContent>删除线</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => (editor.chain().focus() as any).toggleHighlight().run()}
              aria-pressed={editor.isActive('highlight')}
              aria-label="朱砂高亮"
              className={pillClass(editor.isActive('highlight'))}
            >
              <Highlighter size={13} />
            </button>
          </TooltipTrigger>
          <TooltipContent>朱砂墨晕高亮</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleCode().run()}
              aria-pressed={editor.isActive('code')}
              aria-label="行内代码"
              className={pillClass(editor.isActive('code'))}
            >
              <Code size={13.5} />
            </button>
          </TooltipTrigger>
          <TooltipContent>行内代码</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleCodeBlock().run()}
              aria-pressed={editor.isActive('codeBlock')}
              aria-label="代码块"
              className={pillClass(editor.isActive('codeBlock'))}
            >
              <SquareCode size={13.5} />
            </button>
          </TooltipTrigger>
          <TooltipContent>转为代码块</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => (editor.chain().focus() as any).toggleCallout().run()}
              aria-pressed={editor.isActive('callout')}
              aria-label="提示引述块"
              className={pillClass(editor.isActive('callout'))}
            >
              <Quote size={13} />
            </button>
          </TooltipTrigger>
          <TooltipContent>提示引述块</TooltipContent>
        </Tooltip>

        <Separator orientation="vertical" className="mx-1 h-3.5" />

        <button
          type="button"
          onClick={onStartInlineComment}
          className="syncnote-comment-btn inline-flex h-7 items-center gap-1.5 rounded-md bg-accent-soft px-2.5 text-xs font-medium text-accent transition-colors hover:bg-accent-btn hover:text-white"
          title="引用选区并添加批注"
        >
          <MessageSquare size={12.5} />
          <span>批注</span>
        </button>
      </div>
    </BubbleMenu>
  );
};
