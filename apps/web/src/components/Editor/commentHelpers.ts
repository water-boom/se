import type { Editor } from '@tiptap/react';

/**
 * 将带引用前缀的批注正文拆分为正文引用摘录与正文内容。
 */
export function splitQuoteAndBody(content: string): { quote: string | null; body: string } {
  const match = content.match(/^>\s*(.+?)(?:\r?\n\r?\n|\r?\n)([\s\S]*)$/);
  if (!match) return { quote: null, body: content };
  return { quote: match[1].trim(), body: match[2].trim() };
}

export interface ScrollToCommentAnchorOptions {
  /** 是否在定位后将焦点移至锚点元素（默认 false） */
  focus?: boolean;
  /** 是否执行滚动与高亮动画（默认 true；设为 false 可仅探测锚点元素） */
  scroll?: boolean;
}

/**
 * 查找正文中的批注锚点元素，并按需滚动至视口中央并触发 `.nt-comment-flash` 高亮动画。
 */
export function scrollToCommentAnchorElement(
  editor: Editor | null,
  anchorMarkId: string,
  options?: ScrollToCommentAnchorOptions,
): HTMLElement | null {
  if (!editor || editor.isDestroyed || !anchorMarkId) return null;
  const marks = Array.from(editor.view.dom.querySelectorAll<HTMLElement>('mark[data-comment-id]'));
  const target = marks.find((el) => el.getAttribute('data-comment-id') === anchorMarkId);
  if (!target) return null;

  if (options?.focus) {
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }

  if (options?.scroll !== false) {
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'center' });
    marks.forEach((el) => el.classList.remove('nt-comment-flash'));
    void target.offsetWidth;
    target.classList.add('nt-comment-flash');
    window.setTimeout(() => {
      target.classList.remove('nt-comment-flash');
    }, 1700);
  }

  return target;
}
