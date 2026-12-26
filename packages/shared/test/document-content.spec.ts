import { describe, expect, it } from 'vitest';
import { astToMarkdown } from '../src/document-content.js';

describe('astToMarkdown', () => {
  it('serializes hardBreak, underline, and inline marks', () => {
    const ast = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'line1', marks: [{ type: 'underline' }] },
            { type: 'hardBreak' },
            { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
          ],
        },
      ],
    };
    expect(astToMarkdown(ast)).toBe('line1\n**bold**');
  });

  it('uses a longer fence for code blocks containing triple backticks', () => {
    const ast = {
      type: 'codeBlock',
      attrs: { language: 'md' },
      content: [{ type: 'text', text: '```ts\nconst x = 1;\n```' }],
    };
    expect(astToMarkdown(ast)).toBe('````md\n```ts\nconst x = 1;\n```\n````');
  });

  it('preserves inline formula source inside paragraphs', () => {
    const ast = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '公式 $E=mc^2$ 保留' }] }],
    };
    expect(astToMarkdown(ast)).toBe('公式 $E=mc^2$ 保留');
  });
});
