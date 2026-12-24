import { Extension } from '@tiptap/core';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState, Plugin, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import katex from 'katex';
import { findFormulas } from './formula';

function renderFormula(latex: string, display: boolean): string | null {
  try {
    return katex.renderToString(latex, { displayMode: display, throwOnError: true, trust: false });
  } catch {
    return null; // Invalid expressions remain visible and editable.
  }
}

interface FormulaSpan {
  from: number;
  to: number;
  latex: string;
  display: boolean;
}

// Adjacent text nodes can have different marks, even within a single formula.
// Code and non-text nodes stop a run so their contents are never interpreted as math.
function formulaSpans(node: ProseMirrorNode, base: number): FormulaSpan[] {
  const spans: FormulaSpan[] = [];
  let text = '';
  let start = 0;
  const flush = () => {
    for (const formula of findFormulas(text)) {
      spans.push({
        from: base + start + formula.from,
        to: base + start + formula.to,
        latex: formula.latex,
        display: formula.display,
      });
    }
    text = '';
  };
  node.forEach((child, offset) => {
    if (!child.isText || !child.text || child.marks.some((mark) => mark.type.name === 'code')) {
      flush();
      return;
    }
    if (!text) start = offset;
    text += child.text;
  });
  flush();
  return spans;
}

/** Locate a renderable formula whose closing delimiter ends exactly at `pos`. */
function renderedFormulaEndingAt(state: EditorState, pos: number): FormulaSpan | null {
  const $pos = state.doc.resolve(pos);
  const parent = $pos.parent;
  if (!parent.isTextblock || parent.type.spec.code) return null;
  const base = pos - $pos.parentOffset;
  return formulaSpans(parent, base).find((formula) =>
    formula.to === pos && renderFormula(formula.latex, formula.display) !== null,
  ) ?? null;
}

// Decorations leave the original text in the Yjs document, preserving editing and export.
export const FormulaExtension = Extension.create({
  name: 'formulaRendering',
  addProseMirrorPlugins() {
    const editor = this.editor;
    const plugin: Plugin = new Plugin({
      state: {
        init: () => ({ composing: false }),
        apply(tr, value) {
          const meta = tr.getMeta('formula-composing');
          return meta === undefined ? value : { composing: Boolean(meta) };
        },
      },
      props: {
        decorations(state) {
          const decorations: Decoration[] = [];
          const composing = plugin.getState(state)?.composing === true;
          state.doc.descendants((node, pos) => {
            if (!node.isTextblock || node.type.spec.code) return;
            for (const formula of formulaSpans(node, pos + 1)) {
              const { from, to } = formula;
              const { selection } = state;
              // Inside the source or on the opening delimiter the source stays visible:
              // a caret there must never sit beside display:none text and the atomic
              // widget, or Chrome skips it with arrow keys and misplaces deletions.
              // The closing delimiter renders immediately (typing a formula shows the
              // result at once); handleKeyDown below makes that boundary safe to edit.
              const selectionTouchesFormula = selection.empty
                ? selection.from >= from && selection.from < to
                : selection.from <= to && selection.to >= from;
              if (composing || (editor.isEditable && editor.isFocused && selectionTouchesFormula)) continue;
              const rendered = renderFormula(formula.latex, formula.display);
              if (!rendered) continue;
              decorations.push(Decoration.inline(from, to, { class: 'formula-source-hidden' }));
              decorations.push(Decoration.widget(from, () => {
                const el = document.createElement('span');
                el.className = formula.display ? 'formula-rendered formula-block' : 'formula-rendered';
                el.innerHTML = rendered;
                el.title = editor.isEditable ? '点击编辑公式' : formula.latex;
                if (editor.isEditable) el.addEventListener('mousedown', (event) => {
                  event.preventDefault();
                  editor.chain().focus().setTextSelection(from + (formula.display ? 2 : 1)).run();
                });
                return el;
              }, {
                side: -1,
                key: `${from}-${to}-${formula.latex}-${formula.display}-${editor.isEditable ? 'edit' : 'read'}`,
              }));
            }
          });
          return DecorationSet.create(state.doc, decorations);
        },
        handleKeyDown(view, event) {
          if (!editor.isEditable || plugin.getState(view.state)?.composing) return false;
          const { state } = view;
          const { selection } = state;
          if (!selection.empty) return false;
          // The caret rests right after a rendered formula's closing delimiter. The
          // source is visually hidden there, so native editing could delete the whole
          // widget (LaTeX source included) or skip across it. Apply precise
          // single-character edits and caret moves through the document instead.
          const formula = renderedFormulaEndingAt(state, selection.from);
          if (!formula) return false;
          const { key, shiftKey } = event;
          const maxSize = state.doc.content.size;
          if (key === 'Backspace') {
            view.dispatch(state.tr.delete(formula.to - 1, formula.to).scrollIntoView());
            return true;
          }
          if (key === 'Delete') {
            if (formula.to < maxSize) view.dispatch(state.tr.delete(formula.to, formula.to + 1).scrollIntoView());
            return true;
          }
          if (key === 'ArrowLeft' || key === 'ArrowRight') {
            // At the end of the textblock let the native caret cross into the next
            // block; clamping to doc size would create an invalid text selection.
            if (key === 'ArrowRight' && formula.to >= state.doc.resolve(formula.to).end()) return false;
            const target = key === 'ArrowLeft' ? formula.to - 1 : formula.to + 1;
            const next = shiftKey
              ? TextSelection.create(state.doc, formula.to, target)
              : TextSelection.create(state.doc, target);
            view.dispatch(state.tr.setSelection(next).scrollIntoView());
            return true;
          }
          return false;
        },
        handleDOMEvents: {
          // IME composition must happen in visible text: reveal all sources while
          // composing so Chinese input at a formula boundary stays visible and safe.
          compositionstart(view) {
            view.dispatch(view.state.tr.setMeta('formula-composing', true));
            return false;
          },
          compositionend(view) {
            // Defer the re-render: ProseMirror must finish its own composition
            // cleanup before decorations touch the DOM around the committed text,
            // otherwise subsequent input can be misread as composition updates.
            setTimeout(() => {
              if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta('formula-composing', false));
            }, 0);
            return false;
          },
        },
      },
    });
    return [plugin];
  },
});
