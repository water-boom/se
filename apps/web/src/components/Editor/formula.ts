export interface FormulaMatch {
  from: number;
  to: number;
  latex: string;
  display: boolean;
}

function isEscaped(text: string, index: number): boolean {
  let slashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) slashes++;
  return slashes % 2 === 1;
}

/** Find dollar-delimited formulas while leaving Markdown code untouched. */
export function findFormulas(text: string): FormulaMatch[] {
  const matches: FormulaMatch[] = [];
  let codeDelimiter = '';
  for (let i = 0; i < text.length;) {
    if (text[i] === '`' && !isEscaped(text, i)) {
      let end = i;
      while (text[end] === '`') end++;
      const delimiter = text.slice(i, end);
      if (!codeDelimiter) codeDelimiter = delimiter;
      else if (delimiter === codeDelimiter) codeDelimiter = '';
      i = end;
      continue;
    }
    if (codeDelimiter || text[i] !== '$' || isEscaped(text, i)) { i++; continue; }
    const display = text[i + 1] === '$';
    const size = display ? 2 : 1;
    const start = i;
    let end = i + size;
    let hasClosingDelimiter = false;
    if (!display && (end >= text.length || /\s/.test(text[end]))) { i += size; continue; }
    while (end < text.length) {
      if (!display && text[end] === '\n') break;
      if (text[end] === '$' && !isEscaped(text, end) &&
          (display ? text[end + 1] === '$' : text[end + 1] !== '$' && !/\d/.test(text[end + 1] || ''))) {
        hasClosingDelimiter = true;
        break;
      }
      end++;
    }
    const latex = text.slice(i + size, end);
    if (hasClosingDelimiter && latex.trim() && (display || !/\s$/.test(latex))) {
      matches.push({ from: start, to: end + size, latex, display });
      i = end + size;
    } else {
      i += size;
    }
  }
  return matches;
}
