import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { history, redo, undo } from '@tiptap/pm/history';
import { buildContentExtensions } from '../src/components/Editor/extensions';
import {
  computeBlockDropTarget,
  deleteTopLevelBlock,
  duplicateTopLevelBlock,
  getTopLevelBlockRanges,
  moveTopLevelBlock,
} from '../src/components/Editor/blockReorder';

function createTestEditor(content?: Record<string, any>) {
  return new Editor({
    extensions: [...buildContentExtensions()],
    content: content ?? { type: 'doc', content: [{ type: 'paragraph' }] },
  });
}

describe('Notion-style Top-Level Block Drag & Reorder', () => {
  it('computes exact drop boundary index and indicator Y coordinate across block rects', () => {
    const rects = [
      { index: 0, top: 100, bottom: 140, left: 40, width: 600 },
      { index: 1, top: 150, bottom: 210, left: 40, width: 600 },
      { index: 2, top: 220, bottom: 260, left: 40, width: 600 },
    ];

    expect(computeBlockDropTarget([], 120)).toBeNull();
    expect(computeBlockDropTarget(rects, 110)).toEqual({
      targetIndex: 0,
      indicatorClientY: 98,
    });
    expect(computeBlockDropTarget(rects, 160)).toEqual({
      targetIndex: 1,
      indicatorClientY: 145,
    });
    expect(computeBlockDropTarget(rects, 200)).toEqual({
      targetIndex: 2,
      indicatorClientY: 215,
    });
    expect(computeBlockDropTarget(rects, 280)).toEqual({
      targetIndex: 3,
      indicatorClientY: 262,
    });
  });

  it('reorders blocks down and up atomically while preserving tables, taskLists, and inline marks', () => {
    const editor = createTestEditor({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'First Heading' }],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Second ' },
            {
              type: 'text',
              text: 'commented',
              marks: [{ type: 'comment', attrs: { commentId: 'c-1' } }],
            },
          ],
        },
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: true },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Done item' }] }],
            },
          ],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Col' }] }],
                },
              ],
            },
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell' }] }],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(getTopLevelBlockRanges(editor.state.doc).map((b) => b.node.type.name)).toEqual([
      'heading',
      'paragraph',
      'taskList',
      'table',
    ]);

    // No-op moves return false
    expect(moveTopLevelBlock(editor.view, 1, 1)).toBe(false);
    expect(moveTopLevelBlock(editor.view, 1, 2)).toBe(false);
    expect(moveTopLevelBlock(editor.view, -1, 2)).toBe(false);

    // Move paragraph (index 1) to the end (insertion boundary 4)
    expect(moveTopLevelBlock(editor.view, 1, 4)).toBe(true);
    expect(getTopLevelBlockRanges(editor.state.doc).map((b) => b.node.type.name)).toEqual([
      'heading',
      'taskList',
      'table',
      'paragraph',
    ]);

    // Verify CommentMark survived atomic move
    const movedJson = editor.getJSON();
    expect(movedJson.content?.[3]?.content?.[1]?.marks?.[0]?.attrs?.commentId).toBe('c-1');

    // Move table (now index 2) before heading (insertion boundary 0)
    expect(moveTopLevelBlock(editor.view, 2, 0)).toBe(true);
    expect(getTopLevelBlockRanges(editor.state.doc).map((b) => b.node.type.name)).toEqual([
      'table',
      'heading',
      'taskList',
      'paragraph',
    ]);

    editor.destroy();
  });

  it('supports duplicating and deleting top-level blocks cleanly', () => {
    const editor = createTestEditor({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Alpha' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Beta' }] },
      ],
    });

    expect(duplicateTopLevelBlock(editor.view, 0)).toBe(true);
    expect(editor.getJSON().content?.map((n: any) => n.content?.[0]?.text)).toEqual([
      'Alpha',
      'Alpha',
      'Beta',
    ]);

    expect(deleteTopLevelBlock(editor.view, 1)).toBe(true);
    expect(editor.getJSON().content?.map((n: any) => n.content?.[0]?.text)).toEqual([
      'Alpha',
      'Beta',
    ]);

    // Deleting down to last block replaces with an empty paragraph instead of invalid empty doc
    expect(deleteTopLevelBlock(editor.view, 1)).toBe(true);
    expect(deleteTopLevelBlock(editor.view, 0)).toBe(true);
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.state.doc.child(0).textContent).toBe('');

    editor.destroy();
  });

  it('reorders blocks as a single atomic history step supporting Undo and Redo', () => {
    const editor = createTestEditor({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Block One' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Block Two' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Block Three' }] },
      ],
    });

    let pmState = EditorState.create({
      doc: editor.state.doc,
      plugins: [history()],
    });

    const mockView = {
      get state() {
        return pmState;
      },
      dispatch(tr: any) {
        pmState = pmState.apply(tr);
      },
    } as any;

    expect(moveTopLevelBlock(mockView, 2, 0)).toBe(true);
    expect(pmState.doc.toJSON().content.map((n: any) => n.content?.[0]?.text)).toEqual([
      'Block Three',
      'Block One',
      'Block Two',
    ]);

    // Single Undo restores original order cleanly
    expect(undo(pmState, mockView.dispatch)).toBe(true);
    expect(pmState.doc.toJSON().content.map((n: any) => n.content?.[0]?.text)).toEqual([
      'Block One',
      'Block Two',
      'Block Three',
    ]);

    // Redo re-applies the move atomically
    expect(redo(pmState, mockView.dispatch)).toBe(true);
    expect(pmState.doc.toJSON().content.map((n: any) => n.content?.[0]?.text)).toEqual([
      'Block Three',
      'Block One',
      'Block Two',
    ]);

    // Verify Highlight mark is enabled in buildContentExtensions alongside CommentMark
    const highlightEditor = createTestEditor({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Highlighted', marks: [{ type: 'highlight' }] }],
        },
      ],
    });
    expect(highlightEditor.getJSON().content?.[0]?.content?.[0]?.marks?.[0]?.type).toBe(
      'highlight',
    );
    highlightEditor.destroy();

    editor.destroy();
  });
});
