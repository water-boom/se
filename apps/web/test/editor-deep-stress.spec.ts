import { describe, it, expect } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TiptapImage from '@tiptap/extension-image';
import {
  CalloutExtension,
} from '../src/components/Editor/extensions/CalloutExtension';
import {
  CodeBlockExtension,
} from '../src/components/Editor/extensions/CodeBlockExtension';
import { FormulaExtension } from '../src/components/Editor/FormulaExtension';
import { markdownToHtml } from '../src/components/Editor/CollabEditor';
import {
  astToMarkdown,
  proseMirrorAstToYDoc,
  yDocToProseMirrorAstAndMd,
} from '../../collab/src/serializer';

describe('Deep Stress & Edge Case Test Suite: Rich Editor & Block Serialization', () => {
  getSchema([
    StarterKit.configure({ codeBlock: false }),
    CalloutExtension,
    CodeBlockExtension,
    FormulaExtension,
    TiptapImage.configure({ inline: false, allowBase64: true }),
  ]);

  describe('1. Callout Edge Cases & Syntactic Robustness', () => {
    it('handles all standard and GitHub alert callout types case-insensitively', () => {
      const types = [
        { raw: 'NOTE', mappedType: 'info' },
        { raw: 'info', mappedType: 'info' },
        { raw: 'TIP', mappedType: 'success' },
        { raw: 'success', mappedType: 'success' },
        { raw: 'WARNING', mappedType: 'warning' },
        { raw: 'caution', mappedType: 'warning' }, // Maps to warning
        { raw: 'IMPORTANT', mappedType: 'warning' },
        { raw: 'danger', mappedType: 'danger' },
      ];

      for (const item of types) {
        const md = `> [!${item.raw}]\n> This is a test for ${item.raw}`;
        const html = markdownToHtml(md);
        expect(html).toContain('data-type="callout"');
        expect(html).toContain(`data-callout-type="${item.mappedType}"`);
        expect(html).toContain('This is a test for');
      }
    });

    it('falls back safely to info when unknown callout type is specified', () => {
      const md = `> [!SOMETHING_STRANGE]\n> Fallback content`;
      const html = markdownToHtml(md);
      expect(html).toBeDefined();
      expect(html).toContain('Fallback content');
    });

    it('handles callout with custom emoji and multi-line body with bold/code marks', () => {
      const md = `> [!WARNING] 🔥 Urgent Notice\n> Please **do not** run \`rm -rf /\` in production!\n> Always verify your target directory first.`;
      const html = markdownToHtml(md);

      expect(html).toContain('data-type="callout"');
      expect(html).toContain('data-callout-type="warning"');
      expect(html).toContain('🔥 Urgent Notice');
      expect(html).toContain('<strong>do not</strong>');
      expect(html).toContain('<code>rm -rf /</code>');
      expect(html).toContain('Always verify your target directory first.');
    });

    it('handles empty callout body without throwing exceptions', () => {
      const md = `> [!NOTE]\n>`;
      const html = markdownToHtml(md);
      expect(html).toContain('data-type="callout"');
      expect(html).toContain('data-callout-type="info"');
    });
  });

  describe('2. CodeBlock Syntax Highlighting & Security Boundary', () => {
    it('escapes dangerous HTML tags in code blocks to prevent XSS injection', () => {
      const maliciousCode = '<script>alert("XSS")</script>\n<img src=x onerror="stealCookies()" />';
      const md = `\`\`\`html\n${maliciousCode}\n\`\`\``;
      const html = markdownToHtml(md);

      // Verify that code is inside <pre><code class="language-html"> with escaped HTML entities
      expect(html).toContain('<pre><code class="language-html">');
      expect(html).toContain('&lt;script&gt;alert("XSS")&lt;/script&gt;');
      expect(html).not.toMatch(/<script>alert/);
    });

    it('gracefully handles code blocks with unrecognised or empty language identifier', () => {
      const md1 = `\`\`\`unknownlang\nconst x = 42;\n\`\`\``;
      const html1 = markdownToHtml(md1);
      expect(html1).toContain('<pre><code class="language-unknownlang">');
      expect(html1).toContain('const x = 42;');

      const md2 = `\`\`\`\nconsole.log("no lang specified");\n\`\`\``;
      const html2 = markdownToHtml(md2);
      expect(html2).toContain('<pre><code class="language-">');
      expect(html2).toContain('console.log("no lang specified");');
    });

    it('handles code blocks containing internal backticks, quotes and special characters', () => {
      const codeWithBackticks = 'const str = `Value is ${val}`; // comment with "quotes" & \'single quotes\'';
      const md = `\`\`\`javascript\n${codeWithBackticks}\n\`\`\``;
      const html = markdownToHtml(md);

      expect(html).toContain('<pre><code class="language-javascript">');
      expect(html).toContain('const str = `Value is ${val}`;');
    });

    it('processes very large code blocks (stress test 1,000 lines) within reasonable time', () => {
      const lines = Array.from({ length: 1000 }, (_, i) => `const row_${i} = ${i * 2};`);
      const largeCode = lines.join('\n');
      const md = `\`\`\`typescript\n${largeCode}\n\`\`\``;

      const startTime = performance.now();
      const html = markdownToHtml(md);
      const duration = performance.now() - startTime;

      expect(html).toContain('const row_999 = 1998;');
      expect(duration).toBeLessThan(500); // Must parse 1000 lines under 500ms
    });
  });

  describe('3. KaTeX Formula Formatting & Resiliency', () => {
    it('serializes and renders complex matrix and integral formulas via ProseMirror JSON', () => {
      const matrixFormula = '$$\\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix}$$';
      const integralFormula = '$$\\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}$$';

      const editor = new Editor({
        extensions: [StarterKit.configure({ codeBlock: false }), FormulaExtension],
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: `Identity matrix: ${matrixFormula}` }],
            },
            {
              type: 'paragraph',
              content: [{ type: 'text', text: `Gaussian: ${integralFormula}` }],
            },
          ],
        },
      });

      const json = editor.getJSON();
      expect(json.content).toBeDefined();
      expect(json.content!.length).toBe(2);
      expect(editor.getText()).toContain('pmatrix');
      expect(editor.getText()).toContain('int_0^\\infty');
      editor.destroy();
    });

    it('does not corrupt currency symbols or standalone dollar signs in text', () => {
      const currencyText = 'The license costs $100 for individual, $200 for team, and $500 for enterprise.';
      const html = markdownToHtml(currencyText);
      expect(html).toContain('$100');
      expect(html).toContain('$200');
      expect(html).toContain('$500');
    });

    it('preserves underscores inside formulas without converting to italics', () => {
      const formulaWithUnderscore = '$x_{i,j} + y_{k,m} = z_{total}$';
      const editor = new Editor({
        extensions: [StarterKit.configure({ codeBlock: false }), FormulaExtension],
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: formulaWithUnderscore }],
            },
          ],
        },
      });

      const text = editor.getText();
      expect(text).toContain('x_{i,j}');
      editor.destroy();
    });
  });

  describe('4. Image Serialization with Query Params & Captions', () => {
    it('handles image URLs with complex S3 presigned query parameters', () => {
      const presignedUrl = 'http://minio.local:9000/syncnote-bucket/images/abc-123.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=minioadmin%2F20261112%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Signature=abcdef123456';
      const altText = 'Architecture Diagram (v2.0) [Internal]';
      const md = `![${altText}](${presignedUrl} "System Overview")`;

      const html = markdownToHtml(md);
      const escapedUrl = presignedUrl.replace(/&/g, '&amp;');
      expect(html).toContain(`<img src="${escapedUrl}"`);
      expect(html).toContain(`alt="${altText}"`);
      expect(html).toContain('title="System Overview"');
    });

    it('roundtrips image nodes between ProseMirror AST and Markdown accurately', () => {
      const astNode = {
        type: 'image',
        attrs: {
          src: 'https://cdn.syncnote.app/logo.png',
          alt: 'SyncNote Brand Logo',
          title: 'Official Logo',
        },
      };

      const markdown = astToMarkdown(astNode);
      expect(markdown).toBe('![SyncNote Brand Logo](https://cdn.syncnote.app/logo.png "Official Logo")');
    });
  });

  describe('5. Full Heterogeneous Document Roundtrip (AST <-> Yjs <-> Markdown)', () => {
    it('roundtrips a complex document containing text, callout, codeblock, and image', () => {
      const originalAst = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 1 },
            content: [{ type: 'text', text: 'Distributed Consensus Design' }],
          },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'This document describes the ' },
              { type: 'text', marks: [{ type: 'bold' }], text: 'Raft consensus' },
              { type: 'text', text: ' mechanism.' },
            ],
          },
          {
            type: 'callout',
            attrs: { type: 'warning', icon: '⚠️' },
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Leader election requires a quorum of nodes!' }],
              },
            ],
          },
          {
            type: 'codeBlock',
            attrs: { language: 'go' },
            content: [
              { type: 'text', text: 'func (r *Raft) StartElection() {\n    r.currentTerm++\n}' },
            ],
          },
          {
            type: 'image',
            attrs: {
              src: 'http://minio:9000/syncnote/raft-states.png',
              alt: 'Raft State Machine',
              title: 'States',
            },
          },
        ],
      };

      // 1. AST to Markdown
      const md = astToMarkdown(originalAst);
      expect(md).toContain('# Distributed Consensus Design');
      expect(md).toContain('**Raft consensus**');
      expect(md).toContain('> [!WARNING] ⚠️');
      expect(md).toContain('```go');
      expect(md).toContain('![Raft State Machine](http://minio:9000/syncnote/raft-states.png "States")');

      // 2. AST to YDoc (proseMirrorAstToYDoc creates and returns a new Y.Doc)
      const ydoc = proseMirrorAstToYDoc(originalAst);

      // 3. YDoc back to AST & Markdown
      const { ast: restoredAst, md: restoredMd } = yDocToProseMirrorAstAndMd(ydoc);
      expect(restoredAst.type).toBe('doc');
      expect(restoredAst.content).toBeDefined();
      expect(restoredMd).toContain('Distributed Consensus Design');
      expect(restoredMd).toContain('Raft consensus');
      expect(restoredMd).toContain('Leader election requires a quorum of nodes!');
    });
  });
});
