import React, { useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, NodeViewProps } from '@tiptap/react';
import {
  Table2,
  Columns3,
  Plus,
  Trash2,
  User,
  Calendar,
  Type,
  Tag,
  ArrowRight,
} from 'lucide-react';
import { cn } from '../../../lib/utils';

export type BitableColumnType = 'text' | 'status' | 'person' | 'date';
export type BitableViewMode = 'table' | 'kanban';

export interface BitableColumn {
  id: string;
  name: string;
  type: BitableColumnType;
  options?: string[];
}

export interface BitableRow {
  id: string;
  cells: Record<string, string>;
}

export const DEFAULT_STATUS_OPTIONS = ['待启动', '进行中', '待评审', '已定稿'];

export const DEFAULT_BITABLE_COLUMNS: BitableColumn[] = [
  { id: 'col-title', name: '事项名称', type: 'text' },
  { id: 'col-status', name: '状态', type: 'status', options: DEFAULT_STATUS_OPTIONS },
  { id: 'col-owner', name: '负责人', type: 'person' },
  { id: 'col-date', name: '目标日期', type: 'date' },
];

export const DEFAULT_BITABLE_ROWS: BitableRow[] = [
  {
    id: 'row-1',
    cells: {
      'col-title': '三栏工作台与纸墨主题重构',
      'col-status': '已定稿',
      'col-owner': 'Alex Chen',
      'col-date': '11/27',
    },
  },
  {
    id: 'row-2',
    cells: {
      'col-title': 'Git 纵向版本轴与差异对比',
      'col-status': '进行中',
      'col-owner': '体验用户',
      'col-date': '11/28',
    },
  },
  {
    id: 'row-3',
    cells: {
      'col-title': '多维数据视图与 Kanban 协同',
      'col-status': '待评审',
      'col-owner': '团队协同',
      'col-date': '11/30',
    },
  },
];

function getStatusPillStyle(val: string): string {
  if (val === '已定稿' || val === '已完成') {
    return 'border-status-ready/30 bg-status-ready/10 text-status-ready';
  }
  if (val === '进行中') {
    return 'border-accent-border bg-accent-soft text-accent';
  }
  if (val === '待评审') {
    return 'border-status-wip/30 bg-status-wip/10 text-status-wip';
  }
  return 'border-line bg-subtle text-ink-muted';
}

function getColumnIcon(type: BitableColumnType) {
  if (type === 'status') return <Tag size={11} className="text-ink-subtle shrink-0" />;
  if (type === 'person') return <User size={11} className="text-ink-subtle shrink-0" />;
  if (type === 'date') return <Calendar size={11} className="text-ink-subtle shrink-0" />;
  return <Type size={11} className="text-ink-subtle shrink-0" />;
}

export function serializeBitableToMarkdown(attrs: {
  title?: string;
  columns?: BitableColumn[];
  rows?: BitableRow[];
}): string {
  const cols = attrs.columns?.length ? attrs.columns : DEFAULT_BITABLE_COLUMNS;
  const rows = attrs.rows || [];
  const header = `| ${cols.map((c) => c.name.replace(/\|/g, '\\|')).join(' | ')} |`;
  const sep = `| ${cols.map(() => '---').join(' | ')} |`;
  const body = rows.map(
    (r) =>
      `| ${cols
        .map((c) => (r.cells?.[c.id] || '').replace(/\n/g, ' ').replace(/\|/g, '\\|'))
        .join(' | ')} |`,
  );
  const titleLine = attrs.title ? `**${attrs.title}**\n\n` : '';
  return `${titleLine}${[header, sep, ...body].join('\n')}`;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    bitable: {
      insertBitable: (attributes?: {
        title?: string;
        viewMode?: BitableViewMode;
        columns?: BitableColumn[];
        rows?: BitableRow[];
      }) => ReturnType;
    };
  }
}

const BitableNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, editor }) => {
  const isEditable = Boolean(editor?.isEditable);
  const title: string = node.attrs.title || '结构化多维表格';
  const viewMode: BitableViewMode = node.attrs.viewMode === 'kanban' ? 'kanban' : 'table';
  const columns: BitableColumn[] = Array.isArray(node.attrs.columns) && node.attrs.columns.length > 0
    ? node.attrs.columns
    : DEFAULT_BITABLE_COLUMNS;
  const rows: BitableRow[] = Array.isArray(node.attrs.rows) ? node.attrs.rows : DEFAULT_BITABLE_ROWS;

  const [addingCol, setAddingCol] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColType, setNewColType] = useState<BitableColumnType>('text');

  const statusColumn = columns.find((c) => c.type === 'status') || columns[1] || columns[0];
  const titleColumn = columns[0];
  const ownerColumn = columns.find((c) => c.type === 'person');
  const dateColumn = columns.find((c) => c.type === 'date');
  const statusOptions = statusColumn?.options?.length ? statusColumn.options : DEFAULT_STATUS_OPTIONS;

  const updateCell = (rowId: string, colId: string, value: string) => {
    if (!isEditable) return;
    const nextRows = rows.map((r) =>
      r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: value } } : r,
    );
    updateAttributes({ rows: nextRows });
  };

  const cycleStatus = (row: BitableRow, col: BitableColumn) => {
    if (!isEditable) return;
    const opts = col.options?.length ? col.options : DEFAULT_STATUS_OPTIONS;
    const cur = row.cells[col.id] || opts[0];
    const next = opts[(opts.indexOf(cur) + 1) % opts.length];
    updateCell(row.id, col.id, next);
  };

  const handleAddRow = (presetStatus?: string) => {
    if (!isEditable) return;
    const cells: Record<string, string> = {};
    columns.forEach((col, idx) => {
      if (col.id === statusColumn?.id) {
        cells[col.id] = presetStatus || statusOptions[0];
      } else if (idx === 0) {
        cells[col.id] = `新增事项 ${rows.length + 1}`;
      } else {
        cells[col.id] = '';
      }
    });
    updateAttributes({
      rows: [...rows, { id: `row-${Date.now().toString(36)}`, cells }],
    });
  };

  const handleDeleteRow = (rowId: string) => {
    if (!isEditable) return;
    updateAttributes({ rows: rows.filter((r) => r.id !== rowId) });
  };

  const handleAddColumn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEditable || !newColName.trim()) return;
    const nextCol: BitableColumn = {
      id: `col-${Date.now().toString(36)}`,
      name: newColName.trim(),
      type: newColType,
      ...(newColType === 'status' ? { options: DEFAULT_STATUS_OPTIONS } : {}),
    };
    updateAttributes({ columns: [...columns, nextCol] });
    setNewColName('');
    setAddingCol(false);
  };

  const handleDeleteColumn = (colId: string) => {
    if (!isEditable || columns.length <= 1) return;
    updateAttributes({ columns: columns.filter((c) => c.id !== colId) });
  };

  return (
    <NodeViewWrapper className="my-5 select-none" contentEditable={false}>
      <div
        data-type="bitable"
        className="overflow-hidden rounded-lg border border-line bg-surface shadow-ambient"
      >
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sidebar/75 px-3.5 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Table2 size={14} className="shrink-0 text-accent" />
            <input
              type="text"
              value={title}
              disabled={!isEditable}
              onChange={(e) => updateAttributes({ title: e.target.value })}
              className="nt-bare-input min-w-[120px] flex-1 bg-transparent text-xs font-semibold text-ink focus:outline-none"
              aria-label="多维表格标题"
            />
            <span className="font-mono-tabular shrink-0 whitespace-nowrap rounded border border-line bg-surface px-2 py-0.5 text-[10px] text-ink-subtle">
              {rows.length} 条记录
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-md border border-line bg-subtle p-0.5">
              <button
                type="button"
                onClick={() => updateAttributes({ viewMode: 'table' })}
                className={cn(
                  'inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-colors',
                  viewMode === 'table'
                    ? 'bg-surface text-ink shadow-ambient'
                    : 'text-ink-muted hover:text-ink',
                )}
              >
                <Table2 size={11} />
                <span>表格视图</span>
              </button>
              <button
                type="button"
                onClick={() => updateAttributes({ viewMode: 'kanban' })}
                className={cn(
                  'inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-colors',
                  viewMode === 'kanban'
                    ? 'bg-surface text-ink shadow-ambient'
                    : 'text-ink-muted hover:text-ink',
                )}
              >
                <Columns3 size={11} />
                <span>看板视图</span>
              </button>
            </div>

            {isEditable && viewMode === 'table' && (
              <button
                type="button"
                onClick={() => setAddingCol((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
              >
                <Plus size={11} />
                <span>新增列</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline Add Column Strip */}
        {isEditable && addingCol && (
          <form
            onSubmit={handleAddColumn}
            className="flex flex-wrap items-center gap-2 border-b border-line bg-subtle/50 px-3.5 py-2 text-xs"
          >
            <input
              type="text"
              value={newColName}
              onChange={(e) => setNewColName(e.target.value)}
              placeholder="输入列名（如 优先级）…"
              className="h-7 flex-1 min-w-[140px] rounded-md border border-line bg-surface px-2.5 text-xs text-ink placeholder:text-ink-subtle focus:border-line-strong focus:outline-none"
              autoFocus
            />
            <select
              value={newColType}
              onChange={(e) => setNewColType(e.target.value as BitableColumnType)}
              className="h-7 rounded-md border border-line bg-surface px-2 text-xs text-ink focus:outline-none"
            >
              <option value="text">文本</option>
              <option value="status">状态标签</option>
              <option value="person">负责人</option>
              <option value="date">日期</option>
            </select>
            <button
              type="submit"
              disabled={!newColName.trim()}
              className="h-7 rounded-md bg-accent-btn px-2.5 text-[11px] font-medium text-white hover:bg-accent-btn-hover disabled:opacity-45"
            >
              添加
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingCol(false);
                setNewColName('');
              }}
              className="h-7 rounded-md px-2 text-[11px] text-ink-muted hover:bg-hover"
            >
              取消
            </button>
          </form>
        )}

        {/* TABLE VIEW */}
        {viewMode === 'table' ? (
          <div className="overflow-x-auto">
            <table className="!my-0 w-full border-collapse !border-0 !rounded-none text-left text-xs">
              <thead>
                <tr className="border-b border-line bg-sidebar/40">
                  {columns.map((col, idx) => (
                    <th
                      key={col.id}
                      className={cn(
                        '!bg-transparent !border-b !border-r border-line px-3 py-2 text-[11px] font-medium text-ink-muted last:border-r-0',
                        idx === 0 && 'min-w-[200px]',
                      )}
                    >
                      <div className="group flex items-center justify-between gap-1.5">
                        <span className="flex items-center gap-1.5 truncate">
                          {getColumnIcon(col.type)}
                          <span className="truncate">{col.name}</span>
                        </span>
                        {isEditable && idx > 0 && columns.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteColumn(col.id)}
                            className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-ink-subtle hover:text-accent transition-opacity"
                            title={`删除列 ${col.name}`}
                          >
                            <Trash2 size={10.5} />
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                  {isEditable && <th className="w-9 !bg-transparent !border-b border-line px-1" />}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className="group border-b border-line last:border-b-0 transition-colors hover:bg-hover/60"
                  >
                    {columns.map((col) => {
                      const val = row.cells?.[col.id] || '';
                      return (
                        <td
                          key={col.id}
                          className="!border-b !border-r border-line px-3 py-2 align-middle text-xs text-ink last:border-r-0"
                        >
                          {col.type === 'status' ? (
                            <button
                              type="button"
                              disabled={!isEditable}
                              onClick={() => cycleStatus(row, col)}
                              title={isEditable ? '点击切换状态标签' : undefined}
                              className={cn(
                                'inline-flex items-center rounded-[5px] border px-2 py-0.5 text-[11px] font-medium transition-opacity',
                                isEditable ? 'cursor-pointer hover:opacity-80' : 'cursor-default',
                                getStatusPillStyle(val || DEFAULT_STATUS_OPTIONS[0]),
                              )}
                            >
                              {val || DEFAULT_STATUS_OPTIONS[0]}
                            </button>
                          ) : (
                            <input
                              type="text"
                              value={val}
                              disabled={!isEditable}
                              onChange={(e) => updateCell(row.id, col.id, e.target.value)}
                              placeholder="—"
                              className="nt-bare-input w-full bg-transparent text-xs text-ink placeholder:text-ink-subtle/50 focus:outline-none"
                            />
                          )}
                        </td>
                      );
                    })}
                    {isEditable && (
                      <td className="!border-b border-line px-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(row.id)}
                          className="opacity-0 group-hover:opacity-100 rounded p-1 text-ink-subtle transition-opacity hover:bg-hover hover:text-accent"
                          title="删除行"
                        >
                          <Trash2 size={11.5} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>

            {isEditable && (
              <div className="border-t border-line bg-sidebar/25 px-3 py-1.5">
                <button
                  type="button"
                  onClick={() => handleAddRow()}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:bg-hover hover:text-ink"
                >
                  <Plus size={12} />
                  <span>新增记录</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          /* KANBAN VIEW */
          <div className="flex gap-3 overflow-x-auto bg-canvas/40 p-3.5">
            {statusOptions.map((stage) => {
              const stageRows = rows.filter(
                (r) => (r.cells?.[statusColumn?.id] || statusOptions[0]) === stage,
              );
              return (
                <div
                  key={stage}
                  className="flex w-56 shrink-0 flex-col rounded-lg border border-line bg-sidebar/70 p-2.5"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span
                      className={cn(
                        'inline-flex items-center rounded-[5px] border px-2 py-0.5 text-[11px] font-medium',
                        getStatusPillStyle(stage),
                      )}
                    >
                      {stage}
                    </span>
                    <span className="font-mono-tabular text-[10.5px] text-ink-subtle">
                      {stageRows.length}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {stageRows.map((row) => (
                      <div
                        key={row.id}
                        className="rounded-md border border-line bg-surface p-2.5 shadow-ambient space-y-2"
                      >
                        <input
                          type="text"
                          value={row.cells?.[titleColumn.id] || ''}
                          disabled={!isEditable}
                          onChange={(e) => updateCell(row.id, titleColumn.id, e.target.value)}
                          className="nt-bare-input w-full bg-transparent text-xs font-medium text-ink focus:outline-none"
                        />
                        <div className="flex items-center justify-between gap-2 text-[10.5px] text-ink-subtle">
                          <span className="truncate">
                            {ownerColumn ? row.cells?.[ownerColumn.id] || '未指派' : ''}
                            {dateColumn && row.cells?.[dateColumn.id]
                              ? ` · ${row.cells[dateColumn.id]}`
                              : ''}
                          </span>
                          {isEditable && statusColumn && (
                            <button
                              type="button"
                              onClick={() => cycleStatus(row, statusColumn)}
                              className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-accent hover:bg-hover"
                              title="推进到下一阶段"
                            >
                              <span>推进</span>
                              <ArrowRight size={10} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {isEditable && (
                    <button
                      type="button"
                      onClick={() => handleAddRow(stage)}
                      className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-line py-1 text-[11px] text-ink-subtle transition-colors hover:border-line-strong hover:text-ink"
                    >
                      <Plus size={11} />
                      <span>添加卡片</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const BitableExtension = Node.create({
  name: 'bitable',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      title: {
        default: '核心事项多维排期表',
      },
      viewMode: {
        default: 'table',
      },
      columns: {
        default: DEFAULT_BITABLE_COLUMNS,
      },
      rows: {
        default: DEFAULT_BITABLE_ROWS,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="bitable"]',
        getAttrs: (element) => {
          if (typeof element === 'string') return {};
          const raw = element.getAttribute('data-bitable');
          if (!raw) return {};
          try {
            return JSON.parse(raw);
          } catch {
            return {};
          }
        },
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'bitable',
        'data-bitable': JSON.stringify({
          title: node.attrs.title,
          viewMode: node.attrs.viewMode,
          columns: node.attrs.columns,
          rows: node.attrs.rows,
        }),
      }),
      node.attrs.title || '结构化多维表格',
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(BitableNodeView);
  },

  addCommands() {
    return {
      insertBitable:
        (attributes) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: {
              title: attributes?.title || '核心事项多维排期表',
              viewMode: attributes?.viewMode || 'table',
              columns: attributes?.columns || DEFAULT_BITABLE_COLUMNS,
              rows: attributes?.rows || DEFAULT_BITABLE_ROWS,
            },
          }),
    };
  },
});
