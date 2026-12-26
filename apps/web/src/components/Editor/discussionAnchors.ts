import type { Editor } from '@tiptap/react';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { DiscussionQuote } from './discussionSession';

export function liveDiscussionAnchorIds(doc: ProseMirrorNode): Set<string> {
  const ids = new Set<string>();
  doc.descendants((node) => {
    for (const mark of node.marks) {
      if (mark.type.name === 'comment' && mark.attrs.commentId) ids.add(mark.attrs.commentId);
    }
  });
  return ids;
}

/** Capturing an exact selection is intentionally conservative when the shared document has changed. */
export function discussionSelectionIssue(editor: Editor, quote: DiscussionQuote): string | null {
  if (editor.isDestroyed || !editor.isEditable || !editor.state.doc.eq(quote.doc)
    || quote.from < 1 || quote.to <= quote.from || quote.to > editor.state.doc.content.size
    || editor.state.doc.textBetween(quote.from, quote.to, ' ') !== quote.text) {
    return '选区或编辑权限已变化。请重选正文，或取消引用后发布普通讨论。';
  }
  const mark = editor.schema.marks.comment;
  if (!mark) return '这段正文无法添加批注。可以取消引用后发布普通讨论。';
  if (editor.state.doc.rangeHasMark(quote.from, quote.to, mark)) {
    return '所选文字已有批注。请在原讨论中回复，或换一段文字添加批注。';
  }
  let hasText = false;
  let unsupported = false;
  editor.state.doc.nodesBetween(quote.from, quote.to, (node, _position, parent) => {
    if (!node.isText) return;
    hasText = true;
    if (!parent?.type.allowsMarkType(mark)) unsupported = true;
  });
  return hasText && !unsupported ? null : '这段正文无法添加批注。可以取消引用后发布普通讨论。';
}

export function contentWithDiscussionQuote(quote: string, body: string): string {
  return '> ' + quote.trim().replace(/\s+/g, ' ') + '\n\n' + body;
}

/**
 * Never write to the shared document before acknowledgement. Once persisted,
 * losing a live selection keeps a readable discussion, not a failed/retried POST.
 */
export async function persistThenPlaceAnchor<Result>(
  persist: () => Promise<Result>,
  place: (result: Result) => boolean,
): Promise<{ record: Result; anchored: boolean }> {
  const record = await persist();
  try {
    return { record, anchored: place(record) };
  } catch {
    return { record, anchored: false };
  }
}
