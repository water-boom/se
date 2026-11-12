import React from 'react';
import katex from 'katex';
import { findFormulas } from './formula';

/** Render formulas in read-only text; React escapes all non-formula content. */
export function FormulaText({ text }: { text: string }) {
  const children: React.ReactNode[] = [];
  let offset = 0;
  for (const match of findFormulas(text)) {
    children.push(text.slice(offset, match.from));
    try {
      const html = katex.renderToString(match.latex, { displayMode: match.display, throwOnError: true, trust: false });
      children.push(<span key={match.from} className={match.display ? 'formula-rendered formula-block' : 'formula-rendered'} dangerouslySetInnerHTML={{ __html: html }} />);
    } catch {
      children.push(text.slice(match.from, match.to));
    }
    offset = match.to;
  }
  children.push(text.slice(offset));
  return <>{children}</>;
}
