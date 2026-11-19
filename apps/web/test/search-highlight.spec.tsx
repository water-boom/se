import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { HighlightedSnippet } from '../src/components/Modals/SearchModal';

describe('Search result highlights', () => {
  it('highlights matches without treating document content as executable HTML', () => {
    const html = renderToStaticMarkup(<HighlightedSnippet text={'正文 <em>中文</em> <script>alert(1)</script>'} />);
    expect(html).toContain('<mark');
    expect(html).toContain('中文</mark>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
