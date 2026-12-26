import Highlight from '@tiptap/extension-highlight';
import { mergeAttributes } from '@tiptap/core';

export const HIGHLIGHT_COLOR_KEYS = ['clay', 'amber', 'sage', 'mist'] as const;
export type HighlightColorKey = (typeof HIGHLIGHT_COLOR_KEYS)[number];

export const HIGHLIGHT_PALETTE: ReadonlyArray<{
  key: HighlightColorKey;
  label: string;
  shortLabel: string;
}> = [
  { key: 'clay', label: '朱砂高亮', shortLabel: '朱砂' },
  { key: 'amber', label: '琥珀高亮', shortLabel: '琥珀' },
  { key: 'sage', label: '苔青高亮', shortLabel: '苔青' },
  { key: 'mist', label: '雾蓝高亮', shortLabel: '雾蓝' },
];

export function isSemanticHighlightColor(value: unknown): value is HighlightColorKey {
  return (
    typeof value === 'string' &&
    (HIGHLIGHT_COLOR_KEYS as readonly string[]).includes(value)
  );
}

export function highlightColorAttributes(value: unknown): Record<string, any> {
  if (!value || typeof value !== 'string') return {};
  if (isSemanticHighlightColor(value)) {
    return { 'data-color': value };
  }
  const trimmed = value.trim();
  if (!trimmed || /[;{}]/.test(trimmed)) return {};
  return {
    'data-color': trimmed,
    style: `background-color: ${trimmed}; color: inherit`,
  };
}

/**
 * Multicolor highlight with semantic palette keys:
 * - semantic keys render only `data-color="<key>"` (CSS tokens adapt per theme)
 * - legacy inline background colors/hex values stay lossless via inline style
 * - plain `<mark>` without color parses as default `clay`
 */
export const SemanticHighlight = Highlight.configure({
  multicolor: true,
  HTMLAttributes: {},
}).extend({
  addAttributes() {
    const parentAttributes = (this.parent?.() ?? {}) as Record<string, any>;
    const parentColor = parentAttributes.color ?? {};

    return {
      ...parentAttributes,
      color: {
        ...parentColor,
        default: 'clay',
        parseHTML: (element: HTMLElement) => {
          const dataColor = element.getAttribute('data-color');
          if (dataColor) return dataColor;
          const legacy = parentColor.parseHTML?.(element);
          if (legacy) return legacy;
          return 'clay';
        },
        renderHTML: (attributes: Record<string, any>) => {
          const value = attributes.color;
          if (!value) return {};
          if (isSemanticHighlightColor(value)) {
            return { 'data-color': value };
          }
          // Preserve legacy arbitrary CSS colors (hex/rgb etc.) with inline style.
          return parentColor.renderHTML?.(attributes) ?? highlightColorAttributes(value);
        },
      },
    };
  },

  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0];
  },
});
