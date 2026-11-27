import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableCell } from '@tiptap/extension-table-cell';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { AttachmentImage } from '../AttachmentImage';
import { FormulaExtension } from '../FormulaExtension';
import { CalloutExtension } from './CalloutExtension';
import { CodeBlockExtension } from './CodeBlockExtension';
import { CommentMark } from './CommentExtension';
import { BitableExtension } from './BitableExtension';

export function buildContentExtensions(options?: { collaboration?: boolean }) {
  return [
    StarterKit.configure({
      ...(options?.collaboration ? { undoRedo: false } : {}),
      codeBlock: false,
    }),
    Highlight.configure({ multicolor: false }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    FormulaExtension,
    AttachmentImage.configure({
      inline: false,
      allowBase64: true,
    }),
    CodeBlockExtension,
    CalloutExtension,
    BitableExtension,
    CommentMark,
  ];
}
