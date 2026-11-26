import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, Selection } from '@tiptap/pm/state';
import { EditorView } from '@tiptap/pm/view';

export interface TopLevelBlockRange {
  index: number;
  pos: number;
  nodeSize: number;
  end: number;
  node: ProseMirrorNode;
}

export interface BlockRect {
  index: number;
  top: number;
  bottom: number;
  left: number;
  width: number;
}

/**
 * Collect position ranges for every direct child block of the ProseMirror document.
 */
export function getTopLevelBlockRanges(doc: ProseMirrorNode): TopLevelBlockRange[] {
  const blocks: TopLevelBlockRange[] = [];
  doc.forEach((node, offset, index) => {
    blocks.push({
      index,
      pos: offset,
      nodeSize: node.nodeSize,
      end: offset + node.nodeSize,
      node,
    });
  });
  return blocks;
}

/**
 * Compute target insertion boundary index and indicator Y coordinate from block rects.
 */
export function computeBlockDropTarget(
  rects: BlockRect[],
  clientY: number,
): { targetIndex: number; indicatorClientY: number } | null {
  if (rects.length === 0) return null;

  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const mid = r.top + (r.bottom - r.top) / 2;
    if (clientY < mid) {
      const prev = i > 0 ? rects[i - 1] : null;
      const indicatorClientY = prev ? (prev.bottom + r.top) / 2 : r.top - 2;
      return { targetIndex: i, indicatorClientY };
    }
  }

  const last = rects[rects.length - 1];
  return {
    targetIndex: rects.length,
    indicatorClientY: last.bottom + 2,
  };
}

function selectInsertedBlock(tr: any, insertedPos: number, node: ProseMirrorNode) {
  try {
    if (node.isTextblock) {
      const targetPos = Math.min(tr.doc.content.size, insertedPos + 1);
      tr.setSelection(Selection.near(tr.doc.resolve(targetPos)));
    } else if (NodeSelection.isSelectable(node)) {
      tr.setSelection(NodeSelection.create(tr.doc, insertedPos));
    } else {
      const targetPos = Math.min(tr.doc.content.size, insertedPos + 1);
      tr.setSelection(Selection.near(tr.doc.resolve(targetPos)));
    }
  } catch {
    // Keep default selection if node cannot be resolved safely
  }
}

/**
 * Atomically move a top-level block from `fromIndex` to insertion boundary `toIndex` (0..childCount).
 * Preserves inline marks (including CommentMark) and produces a single Yjs/Undo transaction.
 */
export function moveTopLevelBlock(
  view: EditorView,
  fromIndex: number,
  toIndex: number,
): boolean {
  const { state } = view;
  const blocks = getTopLevelBlockRanges(state.doc);
  if (fromIndex < 0 || fromIndex >= blocks.length) return false;
  if (toIndex < 0 || toIndex > blocks.length) return false;
  if (toIndex === fromIndex || toIndex === fromIndex + 1) return false;

  const source = blocks[fromIndex];
  const insertBeforeOriginalPos =
    toIndex < blocks.length ? blocks[toIndex].pos : state.doc.content.size;

  const tr = state.tr;
  tr.delete(source.pos, source.end);
  const mappedInsertPos = tr.mapping.map(insertBeforeOriginalPos);
  tr.insert(mappedInsertPos, source.node);
  selectInsertedBlock(tr, mappedInsertPos, source.node);

  view.dispatch(tr.scrollIntoView());
  return true;
}

/**
 * Duplicate a top-level block immediately below itself.
 */
export function duplicateTopLevelBlock(view: EditorView, index: number): boolean {
  const { state } = view;
  const blocks = getTopLevelBlockRanges(state.doc);
  if (index < 0 || index >= blocks.length) return false;

  const target = blocks[index];
  const clone = target.node.type.create(
    target.node.attrs,
    target.node.content,
    target.node.marks,
  );
  const tr = state.tr.insert(target.end, clone);
  selectInsertedBlock(tr, target.end, clone);
  view.dispatch(tr.scrollIntoView());
  return true;
}

/**
 * Delete a top-level block (if it is the last remaining block, clear its content cleanly).
 */
export function deleteTopLevelBlock(view: EditorView, index: number): boolean {
  const { state } = view;
  const blocks = getTopLevelBlockRanges(state.doc);
  if (index < 0 || index >= blocks.length) return false;

  const target = blocks[index];
  const tr = state.tr;
  if (blocks.length === 1) {
    const emptyPara = state.schema.nodes.paragraph?.create();
    if (!emptyPara) return false;
    tr.replaceWith(target.pos, target.end, emptyPara);
  } else {
    tr.delete(target.pos, target.end);
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}
