import React, { useEffect, useRef, useState } from 'react';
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
  GripVertical,
} from 'lucide-react';
import { cn } from '../../../lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui';

export type BitableColumnType = 'text' | 'status' | 'person' | 'date';
export type BitableViewMode = 'table' | 'kanban';

export interface BitableColumn {
  id: string;
  name: string;
  type: BitableColumnType;
  options?: string[];
  width?: number;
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

const MIN_COLUMN_WIDTH = 112;
const MAX_COLUMN_WIDTH = 440;
const CARD_DRAG_TYPE = 'application/x-noter-bitable-row';
const clampColumnWidth = (pixels: number) =>
  Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(pixels)));

function createBitableId(kind: 'row' | 'col') {
  const values = crypto.getRandomValues(new Uint32Array(3));
  return [kind, ...Array.from(values, (value) => value.toString(36))].join('-');
}

function getDefaultColumnWidth(column: BitableColumn, index: number) {
  return clampColumnWidth(column.width ?? (index === 0 ? 230 : column.type === 'status' ? 126 : 142));
}

function getStatusOptions(column: BitableColumn, value: string): string[] {
  return [...new Set(['', ...(column.options?.length ? column.options : DEFAULT_STATUS_OPTIONS), value])];
}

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
  const [isEditable, setIsEditable] = useState(editor.isEditable);
  useEffect(() => {
    const syncEditable = () => setIsEditable(editor.isEditable);
    syncEditable();
    editor.on('update', syncEditable);
    return () => { editor.off('update', syncEditable); };
  }, [editor]);
  const title: string = node.attrs.title ?? '多维表格';
  const [readerView, setReaderView] = useState<BitableViewMode>();
  const savedView: BitableViewMode = node.attrs.viewMode === 'kanban' ? 'kanban' : 'table';
  const viewMode = isEditable ? savedView : (readerView ?? savedView);
  const columns: BitableColumn[] = Array.isArray(node.attrs.columns) && node.attrs.columns.length > 0
    ? node.attrs.columns
    : DEFAULT_BITABLE_COLUMNS;
  const rows: BitableRow[] = Array.isArray(node.attrs.rows) ? node.attrs.rows : DEFAULT_BITABLE_ROWS;

  const [addingCol, setAddingCol] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColType, setNewColType] = useState<BitableColumnType>('text');

  const [dragOverStatus, setDragOverStatus] = useState<string | null>(null);
  const [draggedRow, setDraggedRow] = useState<string | null>(null);
  const draggedRowRef = useRef<string | null>(null);
  const columnResize = useRef<{ id: string; x: number; width: number } | null>(null);
  const [columnPreview, setColumnPreview] = useState<{ id: string; width: number } | null>(null);
  const statusColumn = columns.find((column) => column.type === 'status');
  const titleColumn = columns[0];
  const ownerColumn = columns.find((c) => c.type === 'person');
  const dateColumn = columns.find((c) => c.type === 'date');
  const extraStatuses = statusColumn ? rows.map((row) => row.cells[statusColumn.id] ?? '') : [];
  const boardStages = statusColumn
    ? [...new Set([...(statusColumn.options?.length ? statusColumn.options : DEFAULT_STATUS_OPTIONS), ...extraStatuses])]
    : [];
  const columnWidths = columns.map((column, index) =>
    columnPreview?.id === column.id ? columnPreview.width : getDefaultColumnWidth(column, index));
  const setViewMode = (nextView: BitableViewMode) => {
    if (isEditable) updateAttributes({ viewMode: nextView });
    else setReaderView(nextView);
  };

  const setColumnWidth = (id: string, width: number) => {
    if (!isEditable) return;
    updateAttributes({ columns: columns.map((column) => (
      column.id === id ? { ...column, width: clampColumnWidth(width) } : column
    )) });
  };

  const clearCardDrag = () => {
    draggedRowRef.current = null;
    setDraggedRow(null);
    setDragOverStatus(null);
  };

  const updateCell = (rowId: string, colId: string, value: string) => {
    if (!isEditable) return;
    const nextRows = rows.map((r) =>
      r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: value } } : r,
    );
    updateAttributes({ rows: nextRows });
  };

  const handleAddRow = (presetStatus?: string) => {
    if (!isEditable) return;
    const cells: Record<string, string> = {};
    columns.forEach((column) => {
      cells[column.id] = column.id === statusColumn?.id ? (presetStatus ?? '') : '';
    });
    updateAttributes({
      rows: [...rows, { id: createBitableId('row'), cells }],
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
      id: createBitableId('col'),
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
                onClick={() => setViewMode('table')}
                aria-pressed={viewMode === 'table'}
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
                onClick={() => setViewMode('kanban')}
                aria-pressed={viewMode === 'kanban'}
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

            {isEditable && (viewMode === 'table' || !statusColumn) && (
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
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) {
                  if (e.key === 'Enter') e.preventDefault();
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setAddingCol(false);
                  setNewColName('');
                }
              }}
              placeholder="输入列名（如 优先级）…"
              className="h-7 flex-1 min-w-[140px] rounded-md border border-line bg-surface px-2.5 text-xs text-ink placeholder:text-ink-subtle focus:border-line-strong focus:outline-none"
              autoFocus
            />
            <Select
              value={newColType}
              onValueChange={(value) => setNewColType(value as BitableColumnType)}
            >
              <SelectTrigger aria-label="新列类型" className="h-7 w-auto min-w-[92px] text-xs">
                <SelectValue>{newColType === 'status' ? '状态标签' : newColType === 'person' ? '负责人' : newColType === 'date' ? '日期' : '文本'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="text">文本</SelectItem>
                <SelectItem value="status">状态标签</SelectItem>
                <SelectItem value="person">负责人</SelectItem>
                <SelectItem value="date">日期</SelectItem>
              </SelectContent>
            </Select>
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
            <table className="sn-bitable-grid border-collapse text-left text-xs" style={{ width: columnWidths.reduce((total, width) => total + width, isEditable ? 36 : 0) }}>
              <colgroup>
                {columns.map((column, index) => <col key={column.id} style={{ width: columnWidths[index] }} />)}
                {isEditable && <col style={{ width: 36 }} />}
              </colgroup>
              <thead>
                <tr className="border-b border-line bg-sidebar/40">
                  {columns.map((col, idx) => (
                    <th
                      key={col.id}
                      className="relative border-b border-r border-line px-3 py-2 text-[11px] font-medium text-ink-muted last:border-r-0"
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
                            className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 rounded p-0.5 text-ink-subtle hover:text-accent transition-opacity"
                            aria-label={`删除列 ${col.name}`}
                            title={`删除列 ${col.name}`}
                          >
                            <Trash2 size={10.5} />
                          </button>
                        )}
                      </div>
                      {isEditable && (
                        <div
                          role="separator"
                          tabIndex={0}
                          aria-label={`调整列宽 ${col.name}`}
                          aria-orientation="vertical"
                          aria-valuemin={MIN_COLUMN_WIDTH}
                          aria-valuemax={MAX_COLUMN_WIDTH}
                          aria-valuenow={columnWidths[idx]}
                          className="sn-bitable-col-resize"
                          onPointerDown={(event) => {
                            if (event.button !== 0) return;
                            event.preventDefault();
                            event.stopPropagation();
                            const width = event.currentTarget.closest('th')?.getBoundingClientRect().width ?? columnWidths[idx];
                            columnResize.current = { id: col.id, x: event.clientX, width };
                            event.currentTarget.setPointerCapture(event.pointerId);
                          }}
                          onPointerMove={(event) => {
                            const start = columnResize.current;
                            if (start?.id === col.id) {
                              setColumnPreview({ id: col.id, width: clampColumnWidth(start.width + event.clientX - start.x) });
                            }
                          }}
                          onPointerUp={(event) => {
                            const start = columnResize.current;
                            if (start?.id === col.id) setColumnWidth(col.id, start.width + event.clientX - start.x);
                            columnResize.current = null;
                            setColumnPreview(null);
                          }}
                          onLostPointerCapture={() => {
                            columnResize.current = null;
                            setColumnPreview(null);
                          }}
                          onKeyDown={(event) => {
                            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                            event.preventDefault();
                            event.stopPropagation();
                            setColumnWidth(col.id, columnWidths[idx] + (event.key === 'ArrowLeft' ? -16 : 16));
                          }}
                        />
                      )}
                    </th>
                  ))}
                  {isEditable && <th className="w-9 !bg-transparent !border-b border-line px-1" />}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className="group border-b border-line last:border-b-0 transition-colors hover:bg-hover"
                  >
                    {columns.map((col) => {
                      const val = row.cells?.[col.id] || '';
                      return (
                        <td
                          key={col.id}
                          className="!border-b !border-r border-line px-3 py-2 align-middle text-xs text-ink last:border-r-0"
                        >
                          {col.type === 'status' ? (
                            <Select
                              value={val || '__none__'}
                              disabled={!isEditable}
                              onValueChange={(value) => updateCell(row.id, col.id, value === '__none__' ? '' : value)}
                            >
                              <SelectTrigger
                                aria-label={`${col.name} · ${row.cells[titleColumn.id] || '未命名记录'}`}
                                className={cn('h-6 w-auto max-w-full gap-1 rounded-md border px-1.5 py-0.5 text-[11px]', getStatusPillStyle(val))}
                              >
                                <SelectValue>{val || '未设置'}</SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {getStatusOptions(col, val).map((status) => (
                                  <SelectItem key={status || '__none__'} value={status || '__none__'}>
                                    {status || '未设置'}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <input
                              type="text"
                              value={val}
                              disabled={!isEditable}
                              onChange={(e) => updateCell(row.id, col.id, e.target.value)}
                              aria-label={col.name}
                              placeholder={col.id === titleColumn.id ? '未命名记录' : '—'}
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
                          className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 rounded p-1 text-ink-subtle transition-opacity hover:bg-hover hover:text-accent"
                          aria-label={`删除记录行 ${row.cells[titleColumn.id] || row.id}`}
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
          statusColumn ? (
            <div className="sn-bitable-board">
              {boardStages.map((stage) => {
                const stageRows = rows.filter((row) => (row.cells[statusColumn.id] ?? '') === stage);
                const label = stage || '未设置';
                return (
                  <section
                    key={stage}
                    aria-label={label}
                    className={cn('sn-bitable-lane', dragOverStatus === stage && 'sn-bitable-lane-over')}
                    onDragOver={(event) => {
                      if (!isEditable || !draggedRowRef.current || !event.dataTransfer.types.includes(CARD_DRAG_TYPE)) return;
                      event.preventDefault();
                      event.stopPropagation();
                      event.dataTransfer.dropEffect = 'move';
                      setDragOverStatus(stage);
                    }}
                    onDragLeave={(event) => {
                      if (!(event.relatedTarget instanceof window.Node) || !event.currentTarget.contains(event.relatedTarget)) {
                        setDragOverStatus((current) => current === stage ? null : current);
                      }
                    }}
                    onDrop={(event) => {
                      const rowId = draggedRowRef.current;
                      if (!isEditable || !rowId || event.dataTransfer.getData(CARD_DRAG_TYPE) !== rowId) return;
                      event.preventDefault();
                      event.stopPropagation();
                      updateCell(rowId, statusColumn.id, stage);
                      clearCardDrag();
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('rounded-md border px-2 py-1 text-[11px] font-medium', getStatusPillStyle(stage))}>{label}</span>
                      <span className="font-mono-tabular text-[11px] text-ink-subtle">{stageRows.length}</span>
                    </div>
                    <div className="space-y-2">
                      {stageRows.map((row) => {
                        const name = row.cells[titleColumn.id] || '未命名记录';
                        return (
                          <article key={row.id} className={cn('sn-bitable-card', draggedRow === row.id && 'opacity-45')}>
                            <div className="flex items-start gap-1.5">
                              {isEditable && (
                                <span
                                  draggable
                                  aria-label={`拖动卡片 ${name}`}
                                  title="拖到另一列以更改状态"
                                  className="cursor-grab rounded p-0.5 text-ink-subtle hover:bg-hover"
                                  onDragStart={(event) => {
                                    event.stopPropagation();
                                    event.dataTransfer.setData(CARD_DRAG_TYPE, row.id);
                                    event.dataTransfer.effectAllowed = 'move';
                                    const card = event.currentTarget.closest('article');
                                    if (card) event.dataTransfer.setDragImage(card, 12, 12);
                                    draggedRowRef.current = row.id;
                                    setDraggedRow(row.id);
                                  }}
                                  onDragEnd={(event) => { event.stopPropagation(); clearCardDrag(); }}
                                ><GripVertical size={14} /></span>
                              )}
                              <input
                                type="text"
                                aria-label="卡片名称"
                                placeholder="未命名记录"
                                value={row.cells[titleColumn.id] || ''}
                                disabled={!isEditable}
                                onChange={(event) => updateCell(row.id, titleColumn.id, event.target.value)}
                                className="nt-bare-input min-w-0 flex-1 bg-transparent text-xs font-medium text-ink"
                              />
                            </div>
                            {(ownerColumn || dateColumn) && (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-muted">
                                {ownerColumn && <span className="flex items-center gap-1"><User size={11} />{row.cells[ownerColumn.id] || '未指派'}</span>}
                                {dateColumn && row.cells[dateColumn.id] && <span className="flex items-center gap-1"><Calendar size={11} />{row.cells[dateColumn.id]}</span>}
                              </div>
                            )}
                            {isEditable && (
                              <Select
                                value={stage || '__none__'}
                                onValueChange={(value) => updateCell(row.id, statusColumn.id, value === '__none__' ? '' : value)}
                              >
                                <SelectTrigger
                                  aria-label={`移动卡片 ${name}`}
                                  className="h-7 w-full text-[11px] text-ink-muted"
                                >
                                  <SelectValue>{stage || '未设置'}</SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                  {getStatusOptions(statusColumn, stage).map((status) => (
                                    <SelectItem key={status || '__none__'} value={status || '__none__'}>
                                      {status || '未设置'}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          </article>
                        );
                      })}
                    </div>
                    {isEditable && (
                      <button type="button" onClick={() => handleAddRow(stage)} className="inline-flex items-center gap-1 self-start rounded px-1.5 py-1 text-[11px] text-ink-muted hover:bg-hover hover:text-ink">
                        <Plus size={12} /> 新增卡片
                      </button>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            <p className="px-4 py-5 text-xs text-ink-muted">添加一个状态列后，即可按状态查看卡片。</p>
          )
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
              title: attributes?.title || '多维表格',
              viewMode: attributes?.viewMode || 'table',
              columns: attributes?.columns || DEFAULT_BITABLE_COLUMNS,
              rows: attributes?.rows || [],
            },
          }),
    };
  },
});
