export interface DiffChunk {
  type: 'add' | 'delete' | 'retain';
  value: string;
}

/**
 * Standard Myers Diff Algorithm (SES - Shortest Edit Script)
 */
export function myersDiff(a: string, b: string): DiffChunk[] {
  if (a === b) {
    return a ? [{ type: 'retain', value: a }] : [];
  }
  if (!a) {
    return b ? [{ type: 'add', value: b }] : [];
  }
  if (!b) {
    return a ? [{ type: 'delete', value: a }] : [];
  }

  const aLines = a.split('\n');
  const bLines = b.split('\n');

  const n = aLines.length;
  const m = bLines.length;
  const max = n + m;
  const v: { [k: number]: number } = { 1: 0 };
  const trace: Array<{ [k: number]: number }> = [];

  for (let d = 0; d <= max; d++) {
    trace.push({ ...v });
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && (v[k - 1] ?? -1) < (v[k + 1] ?? -1))) {
        x = v[k + 1] ?? 0;
      } else {
        x = (v[k - 1] ?? 0) + 1;
      }
      let y = x - k;

      while (x < n && y < m && aLines[x] === bLines[y]) {
        x++;
        y++;
      }

      v[k] = x;
      if (x >= n && y >= m) {
        return backtrack(trace, aLines, bLines, d);
      }
    }
  }

  return [];
}

function backtrack(
  trace: Array<{ [k: number]: number }>,
  a: string[],
  b: string[],
  d: number,
): DiffChunk[] {
  let x = a.length;
  let y = b.length;
  const rawOps: Array<{ type: 'add' | 'delete' | 'retain'; value: string }> = [];

  for (let step = d; step >= 0; step--) {
    const v = trace[step];
    const k = x - y;
    let prevK: number;

    if (k === -step || (k !== step && (v[k - 1] ?? -1) < (v[k + 1] ?? -1))) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }

    const prevX = v[prevK] ?? 0;
    const prevY = prevX - prevK;

    while (x > prevX && y > prevY) {
      rawOps.push({ type: 'retain', value: a[x - 1] });
      x--;
      y--;
    }

    if (step > 0) {
      if (x === prevX) {
        rawOps.push({ type: 'add', value: b[y - 1] });
        y--;
      } else {
        rawOps.push({ type: 'delete', value: a[x - 1] });
        x--;
      }
    }
  }

  rawOps.reverse();

  // Consolidate adjacent chunks of the same operation type
  const consolidated: DiffChunk[] = [];
  for (const op of rawOps) {
    const last = consolidated[consolidated.length - 1];
    if (last && last.type === op.type) {
      last.value += '\n' + op.value;
    } else {
      consolidated.push({ type: op.type, value: op.value });
    }
  }

  return consolidated;
}
