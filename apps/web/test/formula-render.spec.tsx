import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FormulaText } from '../src/components/Editor/FormulaText';

describe('read-only formula rendering', () => {
  it('renders formulas while escaping surrounding document text', () => {
    const html = renderToStaticMarkup(<FormulaText text={'<script>alert(1)</script> $\\frac{1}{2}$'} />);
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('katex');
    expect(html).toContain('mfrac');
  });

  it('keeps invalid LaTeX visible and renders display math', () => {
    const html = renderToStaticMarkup(<FormulaText text={'$\\notacommand$ and $$x^2$$'} />);
    expect(html).toContain('$\\notacommand$');
    expect(html).toContain('formula-block');
  });
});
