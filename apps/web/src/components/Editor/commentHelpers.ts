import type { Editor } from '@tiptap/react';
import type { CommentDto } from '@syncnote/shared';

/** Top-level comments without an anchor mark belong to document-level discussion. */
export function isDocumentDiscussionComment(
  comment: Pick<CommentDto, 'parentId' | 'anchorMarkId'>,
): boolean {
  return !comment.parentId && !comment.anchorMarkId;
}

/** Top-level comments with an anchorMarkId are inline anchored annotations. */
export function isAnchoredTopLevelComment(
  comment: Pick<CommentDto, 'parentId' | 'anchorMarkId'>,
): boolean {
  return !comment.parentId && Boolean(comment.anchorMarkId);
}

export function splitDocumentAndAnchoredComments(comments: CommentDto[]): {
  documentComments: CommentDto[];
  anchoredComments: CommentDto[];
} {
  const documentComments: CommentDto[] = [];
  const anchoredComments: CommentDto[] = [];
  for (const comment of comments) {
    if (isDocumentDiscussionComment(comment)) documentComments.push(comment);
    else if (isAnchoredTopLevelComment(comment)) anchoredComments.push(comment);
  }
  return { documentComments, anchoredComments };
}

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

interface CommentFlashSession {
  anchorMarkId: string;
  editor: Editor | null;
  timer: number;
  cleanup: () => void;
}

let activeFlashSession: CommentFlashSession | null = null;

function findCommentAnchorMarks(
  editor: Editor | null,
  anchorMarkId: string,
): { marks: HTMLElement[]; target: HTMLElement | null } {
  if (!editor || editor.isDestroyed || !anchorMarkId) return { marks: [], target: null };
  const marks = Array.from(editor.view.dom.querySelectorAll<HTMLElement>('mark[data-comment-id]'));
  const target = marks.find((el) => el.getAttribute('data-comment-id') === anchorMarkId) ?? null;
  return { marks, target };
}

function applyCommentAnchorState(
  editor: Editor | null,
  anchorMarkId: string,
  flash: boolean,
): HTMLElement | null {
  const { marks, target } = findCommentAnchorMarks(editor, anchorMarkId);
  if (!target) return null;
  // Mark the located anchor active; state-driven active marks keep their
  // `data-comment-active` attribute so transient jumps never clear them.
  // Guard every DOM write so the MutationObserver below is never self-triggered.
  marks.forEach((el) => {
    if (el === target) return;
    if (el.classList.contains('nt-comment-flash')) el.classList.remove('nt-comment-flash');
    if (el.hasAttribute('data-comment-flash')) el.removeAttribute('data-comment-flash');
    if (el.getAttribute('data-comment-active') !== 'true' && el.classList.contains('active')) {
      el.classList.remove('active');
    }
  });
  if (!target.classList.contains('active')) target.classList.add('active');
  if (flash) {
    if (!target.classList.contains('nt-comment-flash')) {
      void target.offsetWidth;
      target.classList.add('nt-comment-flash');
    }
    if (target.getAttribute('data-comment-flash') !== 'true') {
      target.setAttribute('data-comment-flash', 'true');
    }
  } else {
    if (target.classList.contains('nt-comment-flash')) {
      target.classList.remove('nt-comment-flash');
    }
    if (target.hasAttribute('data-comment-flash')) {
      target.removeAttribute('data-comment-flash');
    }
  }
  return target;
}

function stopActiveFlash(): void {
  if (!activeFlashSession || typeof window === 'undefined') return;
  const { anchorMarkId, editor, timer, cleanup } = activeFlashSession;
  activeFlashSession = null;
  window.clearTimeout(timer);
  cleanup();
  const { marks } = findCommentAnchorMarks(editor, anchorMarkId);
  marks.forEach((el) => {
    el.classList.remove('nt-comment-flash');
    el.removeAttribute('data-comment-flash');
    if (el.getAttribute('data-comment-active') !== 'true') el.classList.remove('active');
  });
}

/**
 * 查找正文中的批注锚点元素，并按需滚动至视口中央并触发 `.nt-comment-flash` 高亮动画。
 * ProseMirror 在焦点/选区变化时可能重建行内 mark 节点，因此闪烁期间会通过
 * MutationObserver + transaction 监听持续重挂状态，直到 1.7s 结束。
 */
export function scrollToCommentAnchorElement(
  editor: Editor | null,
  anchorMarkId: string,
  options?: ScrollToCommentAnchorOptions,
): HTMLElement | null {
  const { target } = findCommentAnchorMarks(editor, anchorMarkId);
  if (!target) return null;

  if (options?.focus) {
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }

  const shouldFlash = options?.scroll !== false;
  if (!shouldFlash) return target;

  if (typeof window !== 'undefined') stopActiveFlash();
  applyCommentAnchorState(editor, anchorMarkId, false);

  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'center' });
  applyCommentAnchorState(editor, anchorMarkId, true);

  if (typeof window !== 'undefined') {
    const dom = editor && !editor.isDestroyed ? editor.view.dom : null;
    let rafId = 0;
    let applying = false;
    const reapply = () => {
      if (applying) return;
      applying = true;
      try {
        // Disconnect while mutating so our own class writes can never queue
        // another observer callback before the next microtask check.
        observer?.disconnect();
        applyCommentAnchorState(editor, anchorMarkId, true);
      } finally {
        if (observer && dom) {
          observer.observe(dom, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'data-comment-id'],
          });
        }
        applying = false;
      }
    };
    if (typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(reapply);
    }
    let observer: MutationObserver | null = null;
    if (dom && typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => reapply());
      observer.observe(dom, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'data-comment-id'],
      });
    }
    const offTransaction = editor
      ? (editor.on('transaction', reapply), () => editor.off('transaction', reapply))
      : () => {};
    const cleanup = () => {
      if (rafId && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
      observer?.disconnect();
      offTransaction();
    };
    const timer = window.setTimeout(() => {
      if (activeFlashSession && activeFlashSession.anchorMarkId === anchorMarkId) {
        stopActiveFlash();
      }
    }, 1700);
    activeFlashSession = { anchorMarkId, editor, timer, cleanup };
  }

  return target;
}
