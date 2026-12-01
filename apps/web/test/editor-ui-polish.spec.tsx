import { describe, it, expect, vi } from 'vitest';
import { formatAvatarInitials } from '../src/lib/utils';
import { buildSlashCommands, flattenSlashCommands } from '../src/components/Editor/slashCommands';
import { serializeBitableToMarkdown } from '../src/components/Editor/extensions/BitableExtension';

describe('Editor UI Polish & Hierarchy', () => {
  it('formats CJK names to a single crisp glyph so avatar circles never wrap or distort', () => {
    expect(formatAvatarInitials('本地用户')).toBe('本');
    expect(formatAvatarInitials('体验用户')).toBe('体');
    expect(formatAvatarInitials('Alex Chen')).toBe('AC');
    expect(formatAvatarInitials('alice')).toBe('AL');
    expect(formatAvatarInitials('')).toBe('访');
  });

  it('organizes SlashMenu into compact level-1 items with nested sub-options for lists and headings', () => {
    const items = buildSlashCommands(null, () => {});
    expect(items.length).toBeLessThanOrEqual(10);

    // Bitable must be exposed directly at level 1 without scrolling
    expect(items.some((item) => item.id === 'bitable')).toBe(true);

    // Bullet / ordered / task lists belong under a nested "分点列表" submenu
    const listGroup = items.find((item) => item.id === 'list-group');
    expect(listGroup?.children?.map((c) => c.id)).toEqual([
      'bullet-list',
      'ordered-list',
      'task-list',
    ]);

    // Leaf items remain searchable when flattened
    const flat = flattenSlashCommands(items);
    expect(flat.some((item) => item.id === 'task-list')).toBe(true);
    expect(flat.some((item) => item.id === 'bullet-list')).toBe(true);
    expect(flat.some((item) => item.id === 'ordered-list')).toBe(true);
    expect(flat.some((item) => item.id === 'bitable')).toBe(true);
  });

  it('serializes Bitable blocks cleanly to GFM Markdown tables', () => {
    const md = serializeBitableToMarkdown({
      title: '排期表',
      columns: [
        { id: 'c1', name: '任务', type: 'text' },
        { id: 'c2', name: '状态', type: 'status' },
      ],
      rows: [{ id: 'r1', cells: { c1: '功能验收', c2: '已定稿' } }],
    });
    expect(md).toContain('**排期表**');
    expect(md).toContain('| 任务 | 状态 |');
    expect(md).toContain('| 功能验收 | 已定稿 |');
  });

  it('makes the attachment picker discoverable for file, PDF, and ZIP searches', () => {
    const openPicker = vi.fn();
    const attachment = flattenSlashCommands(buildSlashCommands(null, openPicker))
      .find((item) => item.keywords.includes('附件'));

    expect(attachment?.keywords).toEqual(expect.arrayContaining(['file', 'pdf', 'zip']));
    attachment?.action?.();
    expect(openPicker).toHaveBeenCalledOnce();
  });
});
