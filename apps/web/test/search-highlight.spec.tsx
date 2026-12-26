import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { HighlightedSnippet, sanitizeSearchSnippet } from '../src/components/Modals/SearchModal';

describe('Search result highlights', () => {
  it('highlights matches without treating document content as executable HTML', () => {
    const html = renderToStaticMarkup(<HighlightedSnippet text={'正文 <em>中文</em> <script>alert(1)</script>'} />);
    expect(html).toContain('<mark');
    expect(html).toContain('中文</mark>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('strips raw Markdown image URIs, links, and table dividers while keeping highlight tags', () => {
    const raw =
      'hello <em>快速</em> ![Screenshot_20261203.jpg](attachment://d7243b86-c8c3-4fe5) [操作手册](attachment://doc-1) | --- | --- | 内容';
    const cleaned = sanitizeSearchSnippet(raw);
    expect(cleaned).not.toContain('attachment://');
    expect(cleaned).not.toContain('Screenshot_20261203.jpg');
    expect(cleaned).not.toContain('---');
    expect(cleaned).not.toContain('|');
    expect(cleaned).toContain('[图片]');
    expect(cleaned).toContain('操作手册');
    expect(cleaned).toContain('<em>快速</em>');
  });
});
