import React from 'react';
import { Editor } from '@tiptap/react';
import {
  Strikethrough,
  Highlighter,
  SquareCode,
  Quote,
  MessageSquare,
} from 'lucide-react';

export interface BubbleToolbarProps {
  editor: Editor;
  position: { top: number; left: number };
  onStartInlineComment: (e: React.MouseEvent) => void;
}

export const BubbleToolbar: React.FC<BubbleToolbarProps> = ({
  editor,
  position,
  onStartInlineComment,
}) => {
  const pillClass = (active: boolean) =>
    `h-7 min-w-[28px] px-1.5 rounded-[6px] inline-flex items-center justify-center transition-colors ${
      active
        ? 'bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] font-medium'
        : 'text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]'
    }`;

  return (
    <div
      role="toolbar"
      aria-label="划词快速格式工具栏"
      style={{
        position: 'fixed',
        top: `${position.top}px`,
        left: `${position.left}px`,
        transform: 'translateX(-50%)',
        zIndex: 50,
      }}
      className="syncnote-bubble-toolbar nt-popover flex items-center gap-0.5 px-1.5 py-1 select-none text-xs"
    >
      <button
        type="button"
        onClick={() => editor.chain().focus().toggleBold().run()}
        aria-pressed={editor.isActive('bold')}
        aria-label="加粗 (Ctrl+B)"
        className={`${pillClass(editor.isActive('bold'))} font-semibold`}
        title="加粗 (Ctrl+B)"
      >
        B
      </button>

      <button
        type="button"
        onClick={() => editor.chain().focus().toggleItalic().run()}
        aria-pressed={editor.isActive('italic')}
        aria-label="斜体 (Ctrl+I)"
        className={`${pillClass(editor.isActive('italic'))} italic font-serif-editorial text-[14px]`}
        title="斜体 (Ctrl+I)"
      >
        I
      </button>

      <button
        type="button"
        onClick={() => editor.chain().focus().toggleStrike().run()}
        aria-pressed={editor.isActive('strike')}
        aria-label="删除线"
        className={pillClass(editor.isActive('strike'))}
        title="删除线"
      >
        <Strikethrough size={13} />
      </button>

      <button
        type="button"
        onClick={() => (editor.chain().focus() as any).toggleHighlight().run()}
        aria-pressed={editor.isActive('highlight')}
        aria-label="朱砂墨晕高亮"
        className={pillClass(editor.isActive('highlight'))}
        title="朱砂墨晕高亮"
      >
        <Highlighter size={13} />
      </button>

      <button
        type="button"
        onClick={() => editor.chain().focus().toggleCode().run()}
        aria-pressed={editor.isActive('code')}
        aria-label="行内代码"
        className={`${pillClass(editor.isActive('code'))} font-mono-tabular text-[11px]`}
        title="行内代码"
      >
        {'</>'}
      </button>

      <button
        type="button"
        onClick={() => editor.chain().focus().toggleCodeBlock().run()}
        aria-pressed={editor.isActive('codeBlock')}
        aria-label="代码块"
        className={pillClass(editor.isActive('codeBlock'))}
        title="代码块"
      >
        <SquareCode size={13.5} />
      </button>

      <button
        type="button"
        onClick={() => (editor.chain().focus() as any).toggleCallout().run()}
        aria-pressed={editor.isActive('callout')}
        aria-label="提示引述块"
        className={pillClass(editor.isActive('callout'))}
        title="提示引述块"
      >
        <Quote size={13} />
      </button>

      <div className="w-px h-3.5 bg-[var(--nt-line)] mx-1" aria-hidden="true" />

      <button
        type="button"
        onClick={onStartInlineComment}
        className="syncnote-comment-btn h-7 px-2 rounded-[6px] inline-flex items-center gap-1.5 text-xs font-medium bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] hover:bg-[var(--nt-accent)] hover:text-white transition-colors"
        title="引用选区并添加批注"
      >
        <MessageSquare size={12.5} />
        <span>批注</span>
      </button>
    </div>
  );
};
