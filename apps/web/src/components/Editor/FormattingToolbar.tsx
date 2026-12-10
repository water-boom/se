import React from 'react';
import { Editor } from '@tiptap/react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Highlighter,
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Minus,
  Paperclip,
  Table as TableIcon,
  Columns3,
  CheckSquare,
} from 'lucide-react';

export interface FormattingToolbarProps {
  editor: Editor;
  isUploadingAttachment: boolean;
  onTriggerAttachmentUpload: () => void;
  onOpenTablePicker?: (anchor: HTMLButtonElement) => void;
}

export const FormattingToolbar: React.FC<FormattingToolbarProps> = ({
  editor,
  isUploadingAttachment,
  onTriggerAttachmentUpload,
  onOpenTablePicker,
}) => {
  const activeBtn = 'bg-[var(--nt-active)] font-semibold text-[var(--nt-ink)]';
  const idleBtn = 'hover:bg-[var(--nt-hover)] text-[var(--nt-muted)]';

  return (
    <div
      role="toolbar"
      aria-label="文档编辑工具栏"
      className="border-b border-line bg-canvas/95 backdrop-blur-sm sticky top-12 z-20 select-none"
    >
      <div className="max-w-[860px] mx-auto px-6 sm:px-10 md:px-12 py-1 flex items-center justify-between overflow-x-auto text-xs text-[var(--nt-ink)]">
        <div className="flex items-center gap-1 flex-shrink-0">
          <div role="group" aria-label="标题层级" className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => editor.chain().focus().setParagraph().run()}
              aria-pressed={editor.isActive('paragraph') && !editor.isActive('heading')}
              className={`px-2 py-1 rounded text-xs transition-colors ${
                editor.isActive('paragraph') && !editor.isActive('heading') ? activeBtn : idleBtn
              }`}
            >
              正文
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
              aria-pressed={editor.isActive('heading', { level: 1 })}
              aria-label="大标题"
              className={`p-1 rounded transition-colors ${
                editor.isActive('heading', { level: 1 }) ? activeBtn : idleBtn
              }`}
            >
              <Heading1 size={15} />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
              aria-pressed={editor.isActive('heading', { level: 2 })}
              aria-label="中标题"
              className={`p-1 rounded transition-colors ${
                editor.isActive('heading', { level: 2 }) ? activeBtn : idleBtn
              }`}
            >
              <Heading2 size={15} />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
              aria-pressed={editor.isActive('heading', { level: 3 })}
              aria-label="小标题"
              className={`p-1 rounded transition-colors ${
                editor.isActive('heading', { level: 3 }) ? activeBtn : idleBtn
              }`}
            >
              <Heading3 size={15} />
            </button>
          </div>

          <span role="separator" className="w-px h-4 bg-[var(--nt-line)] mx-1" />

          <div role="group" aria-label="文本样式" className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleBold().run()}
              aria-pressed={editor.isActive('bold')}
              aria-label="加粗"
              className={`p-1 rounded transition-colors ${editor.isActive('bold') ? activeBtn : idleBtn}`}
            >
              <Bold size={15} />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleItalic().run()}
              aria-pressed={editor.isActive('italic')}
              aria-label="斜体"
              className={`p-1 rounded transition-colors ${editor.isActive('italic') ? activeBtn : idleBtn}`}
            >
              <Italic size={15} />
            </button>
            <button type="button" title="下划线" aria-label="下划线"
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              aria-pressed={editor.isActive('underline')}
              className={`p-1 rounded transition-colors ${editor.isActive('underline') ? activeBtn : idleBtn}`}>
              <Underline size={14} />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleStrike().run()}
              aria-pressed={editor.isActive('strike')}
              aria-label="删除线"
              className={`p-1 rounded transition-colors ${editor.isActive('strike') ? activeBtn : idleBtn}`}
            >
              <Strikethrough size={15} />
            </button>
            <button
              type="button"
              onClick={() => (editor.chain().focus() as any).toggleHighlight().run()}
              aria-pressed={editor.isActive('highlight')}
              aria-label="荧光高亮"
              title="荧光高亮"
              className={`p-1 rounded transition-colors ${
                editor.isActive('highlight') ? activeBtn : idleBtn
              }`}
            >
              <Highlighter size={15} />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleCode().run()}
              aria-pressed={editor.isActive('code')}
              aria-label="行内代码"
              className={`p-1 rounded transition-colors ${editor.isActive('code') ? activeBtn : idleBtn}`}
            >
              <Code size={15} />
            </button>
          </div>

          <span role="separator" className="w-px h-4 bg-[var(--nt-line)] mx-1" />

          <div role="group" aria-label="排版与结构" className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              aria-pressed={editor.isActive('bulletList')}
              title="无序列表"
              className={`p-1 rounded transition-colors ${
                editor.isActive('bulletList') ? activeBtn : idleBtn
              }`}
            >
              <List size={15} />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
              aria-pressed={editor.isActive('orderedList')}
              title="有序列表"
              className={`p-1 rounded transition-colors ${
                editor.isActive('orderedList') ? activeBtn : idleBtn
              }`}
            >
              <ListOrdered size={15} />
            </button>
            <button
              type="button"
              onClick={() => (editor.chain().focus() as any).toggleTaskList().run()}
              aria-pressed={editor.isActive('taskList')}
              title="待办任务列表"
              className={`p-1 rounded transition-colors ${
                editor.isActive('taskList') ? activeBtn : idleBtn
              }`}
            >
              <CheckSquare size={15} />
            </button>
            <button
              type="button"
              onClick={(event) => onOpenTablePicker?.(event.currentTarget)}
              aria-haspopup="menu"
              aria-pressed={editor.isActive('table')}
              title="插入基础表格"
              className={`p-1 rounded transition-colors ${
                editor.isActive('table') ? activeBtn : idleBtn
              }`}
            >
              <TableIcon size={15} />
            </button>
            <button
              type="button"
              onClick={() => (editor.chain().focus() as any).insertBitable().run()}
              aria-pressed={editor.isActive('bitable')}
              title="插入结构化多维表格"
              className={`p-1 rounded transition-colors ${
                editor.isActive('bitable') ? activeBtn : idleBtn
              }`}
            >
              <Columns3 size={15} />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
              aria-pressed={editor.isActive('blockquote')}
              title="引用块"
              className={`p-1 rounded transition-colors ${
                editor.isActive('blockquote') ? activeBtn : idleBtn
              }`}
            >
              <Quote size={15} />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().setHorizontalRule().run()}
              title="插入分割线"
              className={`p-1 rounded transition-colors ${idleBtn}`}
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              disabled={isUploadingAttachment}
              onClick={onTriggerAttachmentUpload}
              aria-label="上传图片或附件"
              title="上传图片或附件"
              className={`p-1 rounded transition-colors ${idleBtn}`}
            >
              {isUploadingAttachment ? (
                <div className="w-3.5 h-3.5 border-2 border-[var(--nt-ink)] border-t-transparent rounded-full animate-spin" />
              ) : (
                <Paperclip size={15} />
              )}
            </button>
          </div>
        </div>

        <div className="text-[11px] text-[var(--nt-subtle)] hidden lg:block flex-shrink-0 pl-3">
          输入 <kbd className="px-1 py-0.2 bg-[var(--nt-hover)] rounded font-mono">/</kbd> 唤出快捷指令
        </div>
      </div>
    </div>
  );
};
