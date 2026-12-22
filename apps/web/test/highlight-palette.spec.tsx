import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Editor } from '@tiptap/core';
import { buildContentExtensions } from '../src/components/Editor/extensions';
import {
  HIGHLIGHT_PALETTE,
  SemanticHighlight,
  highlightColorAttributes,
  isSemanticHighlightColor,
} from '../src/components/Editor/extensions/HighlightExtension';
import { HighlightPicker } from '../src/components/Editor/HighlightPicker';

function createEditor(content: Record<string, any>) {
  return new Editor({
    extensions: [...buildContentExtensions()],
    content,
  });
}

describe('Semantic highlight palette and picker', () => {
  it('exposes four labeled semantic swatches and keeps legacy values distinct', () => {
    expect(HIGHLIGHT_PALETTE.map((item) => item.key)).toEqual(['clay', 'amber', 'sage', 'mist']);
    expect(HIGHLIGHT_PALETTE.map((item) => item.label)).toEqual([
      '朱砂高亮',
      '琥珀高亮',
      '苔青高亮',
      '雾蓝高亮',
    ]);
    expect(isSemanticHighlightColor('clay')).toBe(true);
    expect(isSemanticHighlightColor('#ffcc00')).toBe(false);
    expect(SemanticHighlight.name).toBe('highlight');
  });

  it('renders semantic colors as data-color without inline background and preserves legacy inline colors', () => {
    expect(highlightColorAttributes('sage')).toEqual({ 'data-color': 'sage' });
    expect(highlightColorAttributes('clay')).toEqual({ 'data-color': 'clay' });
    expect(highlightColorAttributes('amber')).toEqual({ 'data-color': 'amber' });
    expect(highlightColorAttributes('mist')).toEqual({ 'data-color': 'mist' });
    const legacy = highlightColorAttributes('#ffcc00');
    expect(legacy['data-color']).toBe('#ffcc00');
    expect(legacy.style).toBe('background-color: #ffcc00; color: inherit');
    expect(highlightColorAttributes('red; background:url(x)')).toEqual({});
  });

  it('keeps semantic color attrs in the document model without injecting styles', () => {
    const editor = createEditor({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '苔青文本', marks: [{ type: 'highlight', attrs: { color: 'sage' } }] },
            { type: 'text', text: ' ' },
            { type: 'text', text: '旧版高亮', marks: [{ type: 'highlight', attrs: { color: '#ffcc00' } }] },
            { type: 'text', text: ' ' },
            { type: 'text', text: '默认高亮', marks: [{ type: 'highlight' }] },
          ],
        },
      ],
    });
    const marks = editor.getJSON().content?.[0]?.content ?? [];
    expect(marks[0]?.marks?.[0]?.attrs?.color).toBe('sage');
    expect(marks[2]?.marks?.[0]?.attrs?.color).toBe('#ffcc00');
    expect(marks[4]?.marks?.[0]?.attrs?.color).toBe('clay');
    editor.destroy();
  });

  it('parses a plain legacy mark as default clay', () => {
    const editor = createEditor({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '普通高亮', marks: [{ type: 'highlight' }] }],
        },
      ],
    });
    const json = editor.getJSON();
    expect(json.content?.[0]?.content?.[0]?.marks?.[0]?.type).toBe('highlight');
    expect(json.content?.[0]?.content?.[0]?.marks?.[0]?.attrs?.color).toBe('clay');
    editor.destroy();
  });

  it('mounts the shared picker control with unified highlight labels', () => {
    const editor = createEditor({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '样本' }] }],
    });
    const html = renderToStaticMarkup(<HighlightPicker editor={editor} />);
    expect(html).toContain('aria-label="文字高亮"');
    expect(html).toContain('aria-label="选择高亮颜色"');
    expect(html).not.toContain('荧光高亮');
    expect(html).not.toContain('朱砂高亮'); // swatches live in the popover until opened
    editor.destroy();
  });
});
