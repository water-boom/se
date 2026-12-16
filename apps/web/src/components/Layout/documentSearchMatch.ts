import type { SearchResultIntent } from '../Modals/searchSession';

export const DOCUMENT_SEARCH_HIGHLIGHT = 'noter-document-search-match';
const EDITOR_SELECTOR =
  '.noter-editor-scroll .noter-print-body .tiptap.ProseMirror';
const TEXT_BLOCK = 'p,h1,h2,h3,h4,h5,h6,pre,td,th,li,blockquote';
const NOISE =
  '[hidden],[aria-hidden="true"],script,style,button,textarea,.sr-only';
const MAX_TEXT_LENGTH = 1_000_000;

export function searchMatchPhrases({
  query,
  bodyExcerpt,
}: Pick<SearchResultIntent, 'query' | 'bodyExcerpt'>): string[] {
  const phrases = new Set<string>();
  const add = (text: string) => {
    const value = text.replace(/\s+/g, ' ').trim();
    if (value && value.length <= 256) phrases.add(value);
  };
  // Prefer the user's complete query, not a possibly ambiguous token.
  add(query);
  if (bodyExcerpt) {
    // The API emits <em> around body hits and can split a hyphenated ID
    // across successive marks. Take the original text between both ends.
    const hits = [...bodyExcerpt.matchAll(/<em>([^<>]+)<\/em>/gi)];
    if (hits.length) {
      const first = hits[0];
      const last = hits[hits.length - 1];
      add(
        bodyExcerpt
          .slice(first.index, last.index! + last[0].length)
          .replace(/<\/?em>/gi, ''),
      );
      for (const hit of hits.sort(
        (left, right) => right[1].length - left[1].length,
      )) {
        if (hit[1].trim().length >= 2 && !/^\d{1,3}$/.test(hit[1].trim()))
          add(hit[1]);
      }
    }
  }
  return [...phrases];
}

export function findSearchMatchOffset(
  text: string,
  phrases: readonly string[],
) {
  for (const phrase of phrases) {
    const pattern = phrase
      .split(/\s+/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+');
    const hit = new RegExp(pattern, 'iu').exec(text);
    if (hit?.[0]) return { start: hit.index, end: hit.index + hit[0].length };
  }
  return null;
}

function matchRange(editor: HTMLElement, phrases: readonly string[]) {
  const doc = editor.ownerDocument;
  const walker = doc.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let buffer = '';
  let block: Element | null = null;
  const segments: { text: Text; start: number; end: number }[] = [];
  for (
    let next = walker.nextNode();
    next && buffer.length < MAX_TEXT_LENGTH;
    next = walker.nextNode()
  ) {
    const node = next as Text;
    const parent = node.parentElement;
    if (!node.data || !parent || parent.closest(NOISE)) continue;
    const nextBlock = parent.closest(TEXT_BLOCK) ?? editor;
    // Inline marks may split a word, but unrelated paragraphs must not concatenate.
    if (block && block !== nextBlock) buffer += '\u0000';
    block = nextBlock;
    const start = buffer.length;
    buffer += node.data;
    segments.push({ text: node, start, end: buffer.length });
  }
  const hit = findSearchMatchOffset(buffer, phrases);
  if (!hit) return null;
  const first = segments.find(
    ({ start, end }) => start <= hit.start && hit.start < end,
  );
  const last = segments.find(
    ({ start, end }) => start < hit.end && hit.end <= end,
  );
  if (!first || !last) return null;
  const range = doc.createRange();
  range.setStart(first.text, hit.start - first.start);
  range.setEnd(last.text, hit.end - last.start);
  return range;
}

type HighlightRuntime = Window & {
  CSS?: {
    highlights?: {
      set: (name: string, value: unknown) => void;
      delete: (name: string) => void;
    };
  };
  Highlight?: new (...ranges: Range[]) => unknown;
};

/** Wait for the authorized editor to render its body. No editor command, DOM edit, or selection write. */
export function locateDocumentSearchMatch(
  shell: HTMLElement,
  intent: SearchResultIntent,
  onDone: (located: boolean) => void,
) {
  const view = shell.ownerDocument.defaultView as HighlightRuntime | null;
  if (!view) {
    onDone(false);
    return () => undefined;
  }
  const phrases = searchMatchPhrases(intent);
  if (!phrases.length) {
    onDone(false);
    return () => undefined;
  }
  let frame = 0;
  let timeout = 0;
  let active = true;

  const stopWaiting = () => {
    observer.disconnect();
    view.cancelAnimationFrame(frame);
    view.clearTimeout(timeout);
  };
  const finish = (located: boolean) => {
    if (!active) return;
    stopWaiting();
    onDone(located);
  };
  const run = () => {
    frame = 0;
    if (!active) return;
    const editor = shell.querySelector<HTMLElement>(EDITOR_SELECTOR);
    if (!editor || !editor.getClientRects().length) return;
    const range = matchRange(editor, phrases);
    const scroll = editor.closest<HTMLElement>('.noter-editor-scroll');
    const first = range?.getClientRects()[0];
    if (!range || !scroll || !first) return;
    const box = scroll.getBoundingClientRect();
    const offset = Math.min(108, scroll.clientHeight * 0.2);
    scroll.scrollTo({
      top: Math.max(0, scroll.scrollTop + first.top - box.top - offset),
      behavior: 'instant',
    });
    const highlight = view.Highlight;
    if (highlight && view.CSS?.highlights) {
      view.CSS.highlights.set(DOCUMENT_SEARCH_HIGHLIGHT, new highlight(range));
    }
    finish(true);
  };
  const queue = () => {
    if (!frame && active) frame = view.requestAnimationFrame(run);
  };
  const observer = new MutationObserver(queue);
  observer.observe(shell, {
    childList: true,
    characterData: true,
    subtree: true,
  });
  timeout = view.setTimeout(() => finish(false), 6500);
  queue();

  return () => {
    active = false;
    stopWaiting();
    view.CSS?.highlights?.delete(DOCUMENT_SEARCH_HIGHLIGHT);
  };
}
