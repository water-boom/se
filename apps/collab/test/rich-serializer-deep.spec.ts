import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import {
  astToMarkdown,
  proseMirrorAstToYDoc,
  xmlFragmentToNodes,
  yDocToProseMirrorAstAndMd,
} from '../src/serializer';

describe('Deep & Robustness Test Suite: Collab Serializer & CRDT Convergence', () => {
  describe('1. Defensive AST to Markdown Transpiler', () => {
    it('returns empty string for null, undefined, and non-object inputs', () => {
      expect(astToMarkdown(null)).toBe('');
      expect(astToMarkdown(undefined)).toBe('');
      expect(astToMarkdown(false as any)).toBe('');
      expect(astToMarkdown({} as any)).toBe('');
    });

    it('safely handles empty doc, empty paragraph, and empty containers', () => {
      expect(astToMarkdown({ type: 'doc', content: [] })).toBe('');
      expect(astToMarkdown({ type: 'paragraph', content: [] })).toBe('');
      expect(astToMarkdown({ type: 'blockquote', content: [] })).toBe('> ');
      expect(astToMarkdown({ type: 'bulletList', content: [] })).toBe('');
      expect(astToMarkdown({ type: 'orderedList', content: [] })).toBe('');
      expect(astToMarkdown({ type: 'callout', attrs: { type: 'info' }, content: [] })).toBe('> [!INFO]\n> ');
    });

    it('handles multiple inline marks (bold + italic + code) cleanly', () => {
      const node = {
        type: 'text',
        text: 'critical_key',
        marks: [
          { type: 'bold' },
          { type: 'italic' },
          { type: 'code' },
        ],
      };
      const md = astToMarkdown(node);
      expect(md).toBe('`***critical_key***`');
    });

    it('formats deeply nested bullet lists and ordered lists without stack overflow', () => {
      const nestedList = {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'text', text: 'Level 1' }],
          },
          {
            type: 'listItem',
            content: [
              { type: 'text', text: 'Level 1 with sublist' },
              {
                type: 'orderedList',
                content: [
                  {
                    type: 'listItem',
                    content: [{ type: 'text', text: 'Sub 1.1' }],
                  },
                  {
                    type: 'listItem',
                    content: [{ type: 'text', text: 'Sub 1.2' }],
                  },
                ],
              },
            ],
          },
        ],
      };

      const md = astToMarkdown(nestedList);
      expect(md).toContain('- Level 1');
      expect(md).toContain('Sub 1.1');
      expect(md).toContain('Sub 1.2');
    });

    it('handles Callouts with custom icons and multi-paragraph content', () => {
      const calloutNode = {
        type: 'callout',
        attrs: { type: 'danger', icon: '🚨' },
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Line 1: High severity CVE detected.' }],
          },
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Line 2: Immediate mitigation required.' }],
          },
        ],
      };

      const md = astToMarkdown(calloutNode);
      expect(md).toBe(
        '> [!DANGER] 🚨\n> Line 1: High severity CVE detected.\n> Line 2: Immediate mitigation required.'
      );
    });

    it('handles code blocks with tabs, indentations, and empty lines', () => {
      const codeNode = {
        type: 'codeBlock',
        attrs: { language: 'python' },
        content: [
          {
            type: 'text',
            text: 'def handle():\n    if True:\n        pass\n\n    return 42',
          },
        ],
      };

      const md = astToMarkdown(codeNode);
      expect(md).toBe('```python\ndef handle():\n    if True:\n        pass\n\n    return 42\n```');
    });
  });

  describe('2. CRDT Multi-Client Concurrency & Deterministic Convergence', () => {
    it('converges deterministically when Client A adds a Callout and Client B concurrently adds a CodeBlock', () => {
      // 1. Initial shared document state
      const initialAst = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Common Header' }],
          },
        ],
      };

      const clientA = proseMirrorAstToYDoc(initialAst);
      const clientB = new Y.Doc();
      Y.applyUpdate(clientB, Y.encodeStateAsUpdate(clientA));

      // Verify identical starting state
      const stateA0 = yDocToProseMirrorAstAndMd(clientA);
      const stateB0 = yDocToProseMirrorAstAndMd(clientB);
      expect(stateA0.md).toBe('Common Header');
      expect(stateB0.md).toBe('Common Header');

      // 2. Client A appends Callout block
      const fragmentA = clientA.getXmlFragment('default');
      const calloutEl = new Y.XmlElement('callout');
      calloutEl.setAttribute('type', 'success');
      calloutEl.setAttribute('icon', '🎉');
      const calloutP = new Y.XmlElement('paragraph');
      const calloutText = new Y.XmlText();
      calloutText.insert(0, 'Client A concurrent contribution');
      calloutP.insert(0, [calloutText]);
      calloutEl.insert(0, [calloutP]);
      fragmentA.insert(fragmentA.length, [calloutEl]);

      // 3. Client B concurrently appends CodeBlock
      const fragmentB = clientB.getXmlFragment('default');
      const codeEl = new Y.XmlElement('codeBlock');
      codeEl.setAttribute('language', 'rust');
      const codeText = new Y.XmlText();
      codeText.insert(0, 'fn main() { println!("Hello from Client B"); }');
      codeEl.insert(0, [codeText]);
      fragmentB.insert(fragmentB.length, [codeEl]);

      // 4. Bidirectional state sync (cross-exchange CRDT update vectors)
      const updateA = Y.encodeStateAsUpdate(clientA);
      const updateB = Y.encodeStateAsUpdate(clientB);

      Y.applyUpdate(clientA, updateB);
      Y.applyUpdate(clientB, updateA);

      // 5. Verify deterministic convergence:
      // Both clients must have the exact same state vector and markdown string
      const stateA1 = yDocToProseMirrorAstAndMd(clientA);
      const stateB1 = yDocToProseMirrorAstAndMd(clientB);

      expect(stateA1.md).toBe(stateB1.md);
      expect(stateA1.md).toContain('Common Header');
      expect(stateA1.md).toContain('> [!SUCCESS] 🎉');
      expect(stateA1.md).toContain('Client A concurrent contribution');
      expect(stateA1.md).toContain('```rust');
      expect(stateA1.md).toContain('fn main() { println!("Hello from Client B"); }');
    });

    it('preserves formatting across save/load state vector cycles with image attachments', () => {
      const ast = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Architecture Diagram' }],
          },
          {
            type: 'image',
            attrs: {
              src: 'https://s3.local/bucket/arch.png',
              alt: 'Architecture',
              title: 'v1.0',
            },
          },
        ],
      };

      const doc = proseMirrorAstToYDoc(ast);
      const binarySnapshot = Y.encodeStateAsUpdate(doc);

      // Reconstruct in a fresh doc
      const freshDoc = new Y.Doc();
      Y.applyUpdate(freshDoc, binarySnapshot);

      const result = yDocToProseMirrorAstAndMd(freshDoc);
      expect(result.md).toContain('## Architecture Diagram');
      expect(result.md).toContain('![Architecture](https://s3.local/bucket/arch.png "v1.0")');
      expect(result.ast.content[1].type).toBe('image');
      expect(result.ast.content[1].attrs.src).toBe('https://s3.local/bucket/arch.png');
    });
  });

  describe('3. Roundtrip Stability & Idempotency', () => {
    it('maintains idempotency when serializing AST -> YDoc -> AST repeatedly', () => {
      const original = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Normal text ' },
              { type: 'text', marks: [{ type: 'bold' }], text: 'bolded' },
              { type: 'text', text: ' and ' },
              { type: 'text', marks: [{ type: 'code' }], text: 'inline_code()' },
            ],
          },
          {
            type: 'callout',
            attrs: { type: 'info', icon: '💡' },
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Tip inside callout' }],
              },
            ],
          },
        ],
      };

      // Cycle 1
      const ydoc1 = proseMirrorAstToYDoc(original);
      const res1 = yDocToProseMirrorAstAndMd(ydoc1);

      // Cycle 2
      const ydoc2 = proseMirrorAstToYDoc(res1.ast);
      const res2 = yDocToProseMirrorAstAndMd(ydoc2);

      expect(res1.md).toBe(res2.md);
      expect(res1.ast).toEqual(res2.ast);
    });
  });
});
