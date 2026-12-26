import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';
import { FormulaExtension } from '../src/components/Editor/FormulaExtension';

describe('formula rendering in the editor', () => {
  const schema = getSchema([StarterKit]);
  const editor = { isEditable: true, isFocused: true };
  const plugin = FormulaExtension.config.addProseMirrorPlugins!.call({ editor } as any)[0];

  function stateWith(text: string, cursor: number, marks: any[] = [], cursorTo = cursor) {
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text(text, marks)])]);
    return EditorState.create({ doc, selection: TextSelection.create(doc, cursor, cursorTo), plugins: [plugin] });
  }

  function decorations(text: string, cursor: number, marks: any[] = [], cursorTo = cursor) {
    return (plugin.props.decorations!.call(plugin, stateWith(text, cursor, marks, cursorTo)) as any)!.find();
  }

  function pressKey(text: string, cursor: number, key: string, shiftKey = false) {
    const state = stateWith(text, cursor);
    let dispatched: any = null;
    const view = { state, dispatch: (tr: any) => { dispatched = tr; } };
    const handled = plugin.props.handleKeyDown!.call(plugin, view as any, { key, shiftKey } as any);
    return { handled, tr: dispatched };
  }

  it('renders outside the selection and reveals source when the cursor enters it', () => {
    expect(decorations('A $x^2$ B', 1)).toHaveLength(2);
    expect(decorations('A $x^2$ B', 5)).toHaveLength(0);
  });

  it('renders immediately at the closing delimiter but reveals source at the opening one', () => {
    // Typing the closing $ must show the rendered result at once (caret at `to`).
    expect(decorations('$x^2$', 6)).toHaveLength(2);
    expect(decorations('A $$x^2$$ B', 10)).toHaveLength(2);
    // The opening delimiter keeps the source visible: a caret there must never sit
    // beside visually hidden text and the atomic widget (Chrome misplaces deletions).
    expect(decorations('$x^2$', 1)).toHaveLength(0);
    expect(decorations('A $$x^2$$ B', 3)).toHaveLength(0);
  });

  it('still renders when the caret is one character away from the formula', () => {
    expect(decorations('A $x^2$ B', 2)).toHaveLength(2);
    expect(decorations('A $x^2$ B', 9)).toHaveLength(2);
  });

  it('reveals the source when a range selection touches a formula boundary', () => {
    expect(decorations('A $x^2$ B', 2, [], 3)).toHaveLength(0);
    expect(decorations('A $x^2$ B', 8, [], 9)).toHaveLength(0);
    expect(decorations('A $x^2$ B', 1, [], 2)).toHaveLength(2);
    expect(decorations('A $x^2$ B', 9, [], 10)).toHaveLength(2);
  });

  it('guards Backspace/Delete at the closing delimiter to single-character edits', () => {
    // Without the guard Chrome deletes the whole widget plus the hidden source.
    const backspace = pressKey('A $x^2$ B', 8, 'Backspace');
    expect(backspace.handled).toBe(true);
    expect(backspace.tr.doc.textContent).toBe('A $x^2 B');
    const del = pressKey('A $x^2$ B', 8, 'Delete');
    expect(del.handled).toBe(true);
    expect(del.tr.doc.textContent).toBe('A $x^2$B');
  });

  it('guards arrow keys at the closing delimiter to precise caret moves', () => {
    const left = pressKey('A $x^2$ B', 8, 'ArrowLeft');
    expect(left.handled).toBe(true);
    expect(left.tr.selection.from).toBe(7);
    const right = pressKey('A $x^2$ B', 8, 'ArrowRight');
    expect(right.handled).toBe(true);
    expect(right.tr.selection.from).toBe(9);
    const shiftLeft = pressKey('A $x^2$ B', 8, 'ArrowLeft', true);
    expect(shiftLeft.handled).toBe(true);
    expect(shiftLeft.tr.selection.empty).toBe(false);
  });

  it('lets the native caret cross the block end after a trailing formula', () => {
    // Clamping to doc size would create an invalid text selection and desync the caret.
    expect(pressKey('$x^2$', 6, 'ArrowRight').handled).toBe(false);
    expect(pressKey('$x^2$', 6, 'ArrowRight', true).handled).toBe(false);
    expect(pressKey('$x^2$', 6, 'ArrowLeft').handled).toBe(true);
  });

  it('leaves keys native away from the closing delimiter and for invalid formulas', () => {
    expect(pressKey('A $x^2$ B', 2, 'Backspace').handled).toBe(false);
    expect(pressKey('A $x^2$ B', 5, 'Backspace').handled).toBe(false);
    expect(pressKey('A $\\notacommand$ B', 17, 'Backspace').handled).toBe(false);
  });

  it('reveals all sources while an IME composition is active', () => {
    let state = stateWith('A $x^2$ B', 1);
    expect((plugin.props.decorations!.call(plugin, state) as any)!.find()).toHaveLength(2);
    state = state.apply(state.tr.setMeta('formula-composing', true));
    expect((plugin.props.decorations!.call(plugin, state) as any)!.find()).toHaveLength(0);
    state = state.apply(state.tr.setMeta('formula-composing', false));
    expect((plugin.props.decorations!.call(plugin, state) as any)!.find()).toHaveLength(2);
  });

  it('renders when the editor loses focus even if its selection stays inside', () => {
    try {
      editor.isFocused = false;
      expect(decorations('A $x^2$ B', 5)).toHaveLength(2);
    } finally {
      editor.isFocused = true;
    }
  });

  it('leaves code and invalid formulas visible as text', () => {
    expect(decorations('$x$', 1, [schema.mark('code')])).toHaveLength(0);
    expect(decorations('A $\\notacommand$ B', 1)).toHaveLength(0);
  });

  it('renders a formula split across text with different formatting', () => {
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [
      schema.text('$E=', [schema.mark('bold')]),
      schema.text('mc^2$'),
    ])]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 9), plugins: [plugin] });
    expect((plugin.props.decorations!.call(plugin, state) as any)!.find()).toHaveLength(2);
    let transaction: any = null;
    const view = { state, dispatch: (tr: any) => { transaction = tr; } };
    expect(plugin.props.handleKeyDown!.call(plugin, view as any, { key: 'Backspace' } as any)).toBe(true);
    expect(transaction.doc.textContent).toBe('$E=mc^2');
  });

  it('does not render across a code-marked text fragment', () => {
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [
      schema.text('$E='),
      schema.text('mc', [schema.mark('code')]),
      schema.text('^2$'),
    ])]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 9), plugins: [plugin] });
    expect((plugin.props.decorations!.call(plugin, state) as any)!.find()).toHaveLength(0);
  });

  it('includes editable mode in formula widget key and wires mousedown only when editable', () => {
    const origEditable = editor.isEditable;
    const origFocused = editor.isFocused;
    try {
      editor.isFocused = false;
      editor.isEditable = false;
      const readWidgets = decorations('A $x^2$ B', 1).filter((d: any) => d.spec?.key);
      expect(readWidgets).toHaveLength(1);
      expect(readWidgets[0].spec.key).toMatch(/-read$/);

      editor.isEditable = true;
      const editWidgets = decorations('A $x^2$ B', 1).filter((d: any) => d.spec?.key);
      expect(editWidgets).toHaveLength(1);
      expect(editWidgets[0].spec.key).toMatch(/-edit$/);
      expect(editWidgets[0].spec.key).not.toBe(readWidgets[0].spec.key);
    } finally {
      editor.isEditable = origEditable;
      editor.isFocused = origFocused;
    }
  });
});
