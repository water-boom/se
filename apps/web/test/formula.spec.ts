import { describe, expect, it } from 'vitest';
import { findFormulas } from '../src/components/Editor/formula';

describe('LaTeX delimiters', () => {
  it('finds inline and display formulas and preserves their offsets', () => {
    const source = '公式 $E=mc^2$，以及 $$\\frac{a}{b}$$。';
    const result = findFormulas(source);
    expect(result.map(({ latex, display }) => ({ latex, display }))).toEqual([
      { latex: 'E=mc^2', display: false },
      { latex: '\\frac{a}{b}', display: true },
    ]);
    expect(result.map(({ from, to }) => source.slice(from, to))).toEqual(['$E=mc^2$', '$$\\frac{a}{b}$$']);
  });

  it('keeps escaped delimiters, Markdown code, prices, and unfinished formulas as text', () => {
    expect(findFormulas('\\$x$ `code $x$`\n```js\n$x$\n```\n价格 $20，未完成 $x')).toEqual([]);
  });

  it('allows multiline display math and ignores escaped dollar signs inside a formula', () => {
    expect(findFormulas('$$\na \\$ b\n$$').map((m) => m.latex)).toEqual(['\na \\$ b\n']);
  });

  it('does not treat a line break as an inline closing delimiter', () => {
    expect(findFormulas('未完成 $x\n下一行')).toEqual([]);
  });

  it('supports formulas beginning with digits without interpreting prices as math', () => {
    expect(findFormulas('$2+2=4$ 和 $1$').map((m) => m.latex)).toEqual(['2+2=4', '1']);
    expect(findFormulas('价格从 $20 降到 $10')).toEqual([]);
  });
});
