import React from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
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
  tablePickerOpen?: boolean;
}

export function readFormattingToolbarInset(scrollContainer: HTMLElement): number {
  if (scrollContainer.dataset.formattingToolbar !== 'true') return 0;
  return Number.parseFloat(getComputedStyle(scrollContainer).getPropertyValue('--noter-format-inset')) || 0;
}

interface FormatButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
}

const FormatButton = ({ label, children, ...props }: FormatButtonProps) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    className="noter-doc-format-button"
    {...props}
  >
    {children}
  </button>
);

function navigateToolbar(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;

  const nextIndex = event.key === 'Home'
    ? 0
    : event.key === 'End'
      ? buttons.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
  event.preventDefault();
  buttons[nextIndex].focus();
}

export const FormattingToolbar: React.FC<FormattingToolbarProps> = ({
  editor,
  isUploadingAttachment,
  onTriggerAttachmentUpload,
  onOpenTablePicker,
  tablePickerOpen = false,
}) => {
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const isActive = (name: string, attributes?: Record<string, unknown>) =>
        current?.isActive(name, attributes) ?? false;
      return {
        paragraph: isActive('paragraph'),
        heading1: isActive('heading', { level: 1 }),
        heading2: isActive('heading', { level: 2 }),
        heading3: isActive('heading', { level: 3 }),
        bold: isActive('bold'),
        italic: isActive('italic'),
        underline: isActive('underline'),
        strike: isActive('strike'),
        highlight: isActive('highlight'),
        code: isActive('code'),
        bulletList: isActive('bulletList'),
        orderedList: isActive('orderedList'),
        taskList: isActive('taskList'),
        table: isActive('table'),
        bitable: isActive('bitable'),
        blockquote: isActive('blockquote'),
      };
    },
  });

  return (
    <div
      role="toolbar"
      aria-label="文档编辑工具栏"
      className="noter-doc-format print:hidden"
      onKeyDown={navigateToolbar}
    >
      <div className="noter-doc-format-strip">
        <div role="group" aria-label="标题层级">
          <FormatButton
            label="正文"
            aria-pressed={active.paragraph && !(active.heading1 || active.heading2 || active.heading3)}
            onClick={() => editor.chain().focus().setParagraph().run()}
          >
            正文
          </FormatButton>
          <FormatButton label="大标题" aria-pressed={active.heading1}
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>
            <Heading1 size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="中标题" aria-pressed={active.heading2}
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
            <Heading2 size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="小标题" aria-pressed={active.heading3}
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
            <Heading3 size={16} aria-hidden="true" />
          </FormatButton>
        </div>

        <span className="noter-doc-format-divider" aria-hidden="true" />

        <div role="group" aria-label="文本样式">
          <FormatButton label="加粗" aria-pressed={active.bold}
            onClick={() => editor.chain().focus().toggleBold().run()}>
            <Bold size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="斜体" aria-pressed={active.italic}
            onClick={() => editor.chain().focus().toggleItalic().run()}>
            <Italic size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="下划线" aria-pressed={active.underline}
            onClick={() => editor.chain().focus().toggleUnderline().run()}>
            <Underline size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="删除线" aria-pressed={active.strike}
            onClick={() => editor.chain().focus().toggleStrike().run()}>
            <Strikethrough size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="荧光高亮" aria-pressed={active.highlight}
            onClick={() => editor.chain().focus().toggleHighlight().run()}>
            <Highlighter size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="行内代码" aria-pressed={active.code}
            onClick={() => editor.chain().focus().toggleCode().run()}>
            <Code size={16} aria-hidden="true" />
          </FormatButton>
        </div>

        <span className="noter-doc-format-divider" aria-hidden="true" />

        <div role="group" aria-label="排版与结构">
          <FormatButton label="无序列表" aria-pressed={active.bulletList}
            onClick={() => editor.chain().focus().toggleBulletList().run()}>
            <List size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="有序列表" aria-pressed={active.orderedList}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}>
            <ListOrdered size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="待办任务列表" aria-pressed={active.taskList}
            onClick={() => editor.chain().focus().toggleTaskList().run()}>
            <CheckSquare size={16} aria-hidden="true" />
          </FormatButton>
          {onOpenTablePicker && (
            <FormatButton label="插入基础表格" aria-haspopup="menu" aria-expanded={tablePickerOpen}
              data-current={active.table} onClick={(event) => onOpenTablePicker(event.currentTarget)}>
              <TableIcon size={16} aria-hidden="true" />
            </FormatButton>
          )}
          <FormatButton label="插入结构化多维表格" data-current={active.bitable}
            onClick={() => editor.chain().focus().insertBitable().run()}>
            <Columns3 size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="引用块" aria-pressed={active.blockquote}
            onClick={() => editor.chain().focus().toggleBlockquote().run()}>
            <Quote size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton label="插入分割线"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}>
            <Minus size={16} aria-hidden="true" />
          </FormatButton>
          <FormatButton
            label="上传图片或附件"
            disabled={isUploadingAttachment}
            onClick={onTriggerAttachmentUpload}
          >
            {isUploadingAttachment ? (
              <span aria-hidden="true" className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <Paperclip size={16} aria-hidden="true" />
            )}
          </FormatButton>
        </div>
      </div>
    </div>
  );
};
