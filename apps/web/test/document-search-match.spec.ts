import { describe, expect, it } from 'vitest';
import { findSearchMatchOffset, searchMatchPhrases } from '../src/components/Layout/documentSearchMatch';

describe('transient document search match', () => {
  it('rejoins short identifiers across API-highlight markup, preferring the full query', () => {
    expect(searchMatchPhrases({
      query: ' SX-ENV-42 ',
      bodyExcerpt: '权限未开通：<em>SX</em>-<em>ENV</em>-<em>42</em>',
    })).toEqual(['SX-ENV-42', 'ENV', 'SX']);
    const body = '列出有效环境与回归步骤：sx-env-42';
    const range = findSearchMatchOffset(body, searchMatchPhrases({ query: 'SX-ENV-42' }));
    expect(body.slice(range?.start, range?.end)).toBe('sx-env-42');
  });

  it('ignores unmarked title-like fallback and escapes literal regex punctuation', () => {
    expect(searchMatchPhrases({ query: 'A.*', bodyExcerpt: '其他无关正文' })).toEqual(['A.*']);
    expect(findSearchMatchOffset('A123 范例', ['A.*'])).toBeNull();
    expect(findSearchMatchOffset('服务 A.* 通过', ['A.*'])).toEqual({ start: 3, end: 6 });
    expect(findSearchMatchOffset('QA\u0000guide', ['QA guide'])).toBeNull();
    expect(findSearchMatchOffset('QA\tguide', ['QA guide'])).toEqual({ start: 0, end: 8 });
  });
});
