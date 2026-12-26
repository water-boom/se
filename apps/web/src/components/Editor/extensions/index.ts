import StarterKit from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import { columnResizing } from '@tiptap/pm/tables';
import { TableRow } from '@tiptap/extension-table-row';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableCell } from '@tiptap/extension-table-cell';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { AttachmentFile, type FileAccess } from '../AttachmentFile';
import { AttachmentImage } from '../AttachmentImage';
import { FormulaExtension } from '../FormulaExtension';
import { CalloutExtension } from './CalloutExtension';
import { CodeBlockExtension } from './CodeBlockExtension';
import { CommentMark } from './CommentExtension';
import { BitableExtension } from './BitableExtension';
import { SemanticHighlight } from './HighlightExtension';

const DocumentTable = Table.extend({
  addProseMirrorPlugins() {
    const plugins = this.parent?.() ?? [];
    if (!this.options.resizable || this.editor.isEditable) return plugins;
    // Collaboration starts read-only. Register the plugin now so it can react when editing is enabled.
    return [
      columnResizing({
        handleWidth: this.options.handleWidth,
        cellMinWidth: this.options.cellMinWidth,
        defaultCellMinWidth: this.options.cellMinWidth,
        lastColumnResizable: this.options.lastColumnResizable,
        View: null,
      }),
      ...plugins,
    ];
  },
}).configure({ resizable: true, renderWrapper: true, cellMinWidth: 104 });

export function buildContentExtensions(options?: { collaboration?: boolean; fileAccess?: FileAccess }) {
  return [
    StarterKit.configure({
      ...(options?.collaboration ? { undoRedo: false } : {}),
      codeBlock: false,
    }),
    SemanticHighlight,
    DocumentTable,
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    FormulaExtension,
    AttachmentFile.configure(options?.fileAccess ?? {}),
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
