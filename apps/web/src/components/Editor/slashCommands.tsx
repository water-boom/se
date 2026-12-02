import { Editor } from '@tiptap/react';
import {
  Type,
  Heading1,
  Heading2,
  Heading3,
  CheckSquare,
  List,
  ListOrdered,
  Table as TableIcon,
  Columns3,
  Quote,
  Minus,
  Code,
  AlertCircle,
  Paperclip,
} from 'lucide-react';
import { SlashCommandItem } from './SlashMenu';

export function buildSlashCommands(
  editor: Editor | null,
  onTriggerAttachmentUpload: () => void,
): SlashCommandItem[] {
  return [
    {
      id: 'paragraph',
      category: '基础块',
      label: '普通正文',
      keywords: ['text', 'p', 'paragraph', '正文'],
      icon: <Type size={14} />,
      action: () => editor?.chain().focus().setParagraph().run(),
    },
    {
      id: 'heading-group',
      category: '基础块',
      label: '标题层级',
      hint: 'H1 · H2 · H3',
      keywords: ['heading', 'h1', 'h2', 'h3', '标题'],
      icon: <Heading1 size={14} />,
      children: [
        {
          id: 'h1',
          category: '标题层级',
          label: '大标题 (H1)',
          keywords: ['h1', 'heading1', '1', '大标题', '标题'],
          icon: <Heading1 size={14} />,
          action: () => editor?.chain().focus().toggleHeading({ level: 1 }).run(),
        },
        {
          id: 'h2',
          category: '标题层级',
          label: '中标题 (H2)',
          keywords: ['h2', 'heading2', '2', '中标题', '标题'],
          icon: <Heading2 size={14} />,
          action: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
        },
        {
          id: 'h3',
          category: '标题层级',
          label: '小标题 (H3)',
          keywords: ['h3', 'heading3', '3', '小标题', '标题'],
          icon: <Heading3 size={14} />,
          action: () => editor?.chain().focus().toggleHeading({ level: 3 }).run(),
        },
      ],
    },
    {
      id: 'list-group',
      category: '分点与任务',
      label: '分点列表',
      hint: '圆点 · 序号 · 待办',
      keywords: ['list', 'ul', 'ol', 'todo', 'task', 'checklist', '列表', '分点', '圆点', '序号', '待办'],
      icon: <List size={14} />,
      children: [
        {
          id: 'bullet-list',
          category: '分点列表',
          label: '圆点列表',
          keywords: ['ul', 'bullet', 'list', '圆点', '无序列表', '分点'],
          icon: <List size={14} />,
          action: () => editor?.chain().focus().toggleBulletList().run(),
        },
        {
          id: 'ordered-list',
          category: '分点列表',
          label: '数字序号列表',
          keywords: ['ol', 'ordered', 'number', '序号', '数字', '有序列表', '分点'],
          icon: <ListOrdered size={14} />,
          action: () => editor?.chain().focus().toggleOrderedList().run(),
        },
        {
          id: 'task-list',
          category: '分点列表',
          label: '待办清单 (Checklist)',
          keywords: ['todo', 'task', 'checklist', '待办', '任务', '勾选'],
          icon: <CheckSquare size={14} />,
          action: () => (editor?.chain().focus() as any)?.toggleTaskList()?.run(),
        },
      ],
    },
    {
      id: 'bitable',
      category: '表格与数据',
      label: '多维表格',
      hint: '带字段类型、状态与看板的记录表',
      keywords: ['bitable', 'database', 'kanban', 'table', 'duowei', '多维', '表格', '看板'],
      icon: <Columns3 size={14} className="text-accent" />,
      action: () => (editor?.chain().focus() as any)?.insertBitable()?.run(),
    },
    {
      id: 'table',
      category: '表格与数据',
      label: '基础表格',
      hint: '文档中的行列表格，选择初始尺寸',
      keywords: ['table', 'grid', 'biaoge', '表格', '基础表格'],
      icon: <TableIcon size={14} />,
      children: [[2, 2], [3, 3], [4, 3], [5, 4], [6, 6]].map(([rows, cols]) => ({
        id: `table-${rows}x${cols}`,
        category: '基础表格',
        label: `${rows} 行 × ${cols} 列`,
        keywords: ['table', '表格'],
        icon: <TableIcon size={13} />,
        action: () => editor?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run(),
      })),
    },
    {
      id: 'code-block',
      category: '代码与高级',
      label: '程序代码块',
      keywords: ['code', 'codeblock', 'js', 'ts', '代码'],
      icon: <Code size={14} />,
      action: () => editor?.chain().focus().toggleCodeBlock().run(),
    },
    {
      id: 'callout-group',
      category: '代码与高级',
      label: '引用与提示',
      hint: '引用 · 提示框 · 分割线',
      keywords: ['quote', 'callout', 'hr', 'divider', '引用', '提示', '分割线'],
      icon: <Quote size={14} />,
      children: [
        {
          id: 'blockquote',
          category: '引用与提示',
          label: '引用块',
          keywords: ['quote', 'blockquote', '引用'],
          icon: <Quote size={14} />,
          action: () => editor?.chain().focus().toggleBlockquote().run(),
        },
        {
          id: 'callout-info',
          category: '引用与提示',
          label: '提示框 (信息)',
          keywords: ['callout', 'info', 'note', '提示'],
          icon: <AlertCircle size={14} className="text-accent" />,
          action: () => (editor?.chain().focus() as any)?.setCallout({ type: 'info' })?.run(),
        },
        {
          id: 'callout-warning',
          category: '引用与提示',
          label: '提示框 (警告)',
          keywords: ['callout', 'warning', '警告'],
          icon: <AlertCircle size={14} className="text-status-wip" />,
          action: () => (editor?.chain().focus() as any)?.setCallout({ type: 'warning' })?.run(),
        },
        {
          id: 'hr',
          category: '引用与提示',
          label: '水平分割线',
          keywords: ['hr', 'line', 'divider', '分割线'],
          icon: <Minus size={14} />,
          action: () => editor?.chain().focus().setHorizontalRule().run(),
        },
      ],
    },
    {
      id: 'math-group',
      category: '代码与高级',
      label: '数学公式',
      hint: '行内 · 段落',
      keywords: ['math', 'latex', 'katex', '公式'],
      icon: <span className="font-serif italic text-xs font-semibold">∑</span>,
      children: [
        {
          id: 'inline-math',
          category: '数学公式',
          label: '行内数学公式',
          keywords: ['math', 'latex', 'katex', 'inline', '行内公式'],
          icon: <span className="font-serif italic text-xs font-semibold">ƒ</span>,
          action: () => editor?.chain().focus().insertContent('$E=mc^2$').run(),
        },
        {
          id: 'block-math',
          category: '数学公式',
          label: '独立段落公式',
          keywords: ['math', 'blockmath', 'katex', '段落公式'],
          icon: <span className="font-serif italic text-xs font-semibold">∑</span>,
          action: () => editor?.chain().focus().insertContent('$$\\frac{a}{b}$$').run(),
        },
      ],
    },
    {
      id: 'image-upload',
      category: '代码与高级',
      label: '上传图片 / 附件',
      keywords: ['image', 'img', 'upload', 'file', 'pdf', 'zip', '图片', '附件', '文件'],
      icon: <Paperclip size={14} />,
      action: onTriggerAttachmentUpload,
    },
  ];
}

export function flattenSlashCommands(items: SlashCommandItem[]): SlashCommandItem[] {
  const flat: SlashCommandItem[] = [];
  for (const item of items) {
    if (item.children && item.children.length > 0) {
      flat.push(...flattenSlashCommands(item.children));
    } else {
      flat.push(item);
    }
  }
  return flat;
}
