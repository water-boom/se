export interface DiffChunk {
  type: 'add' | 'delete' | 'retain';
  value: string;
}

const MAX_EDIT_DISTANCE = 1500;

/**
 * Myers Shortest Edit Script (SES) line diff with:
 * 1. O(N+M) common prefix/suffix trimming so localized edits run in linear time and O(1) extra space;
 * 2. Contiguous Int32Array snapshots instead of object cloning (true O(D^2) space, no V8 dictionary mode);
 * 3. Bounded edit-distance fallback preserving exact round-trip reconstruction invariants.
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

  let prefixLen = 0;
  const minLen = Math.min(aLines.length, bLines.length);
  while (prefixLen < minLen && aLines[prefixLen] === bLines[prefixLen]) {
    prefixLen++;
  }

  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    aLines[aLines.length - 1 - suffixLen] === bLines[bLines.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const midA = aLines.slice(prefixLen, aLines.length - suffixLen);
  const midB = bLines.slice(prefixLen, bLines.length - suffixLen);

  const consolidated: DiffChunk[] = [];
  const pushChunk = (type: DiffChunk['type'], value: string) => {
    const last = consolidated[consolidated.length - 1];
    if (last && last.type === type) {
      last.value += '\n' + value;
    } else {
      consolidated.push({ type, value });
    }
  };

  if (prefixLen > 0) {
    pushChunk('retain', aLines.slice(0, prefixLen).join('\n'));
  }

  if (midA.length === 0 && midB.length > 0) {
    pushChunk('add', midB.join('\n'));
  } else if (midB.length === 0 && midA.length > 0) {
    pushChunk('delete', midA.join('\n'));
  } else if (midA.length > 0 && midB.length > 0) {
    const midOps = diffMiddle(midA, midB);
    for (const op of midOps) {
      pushChunk(op.type, op.value);
    }
  }

  if (suffixLen > 0) {
    pushChunk('retain', aLines.slice(aLines.length - suffixLen).join('\n'));
  }

  return consolidated;
}

function diffMiddle(aLines: string[], bLines: string[]): DiffChunk[] {
  const n = aLines.length;
  const m = bLines.length;
  const max = n + m;
  const limit = Math.min(max, MAX_EDIT_DISTANCE);
  const offset = limit;
  const v = new Int32Array(2 * limit + 1);
  v.fill(-1);
  v[offset + 1] = 0;

  // Each step d stores only the active diagonal slice [-d, d] of size 2d + 1.
  const trace: Int32Array[] = [];

  for (let d = 0; d <= limit; d++) {
    trace.push(v.slice(offset - d, offset + d + 1));

    for (let k = -d; k <= d; k += 2) {
      const idx = offset + k;
      let x: number;
      if (k === -d || (k !== d && v[idx - 1] < v[idx + 1])) {
        x = v[idx + 1];
      } else {
        x = v[idx - 1] + 1;
      }
      let y = x - k;

      while (x < n && y < m && aLines[x] === bLines[y]) {
        x++;
        y++;
      }

      v[idx] = x;
      if (x >= n && y >= m) {
        return backtrack(trace, aLines, bLines, d);
      }
    }
  }

  // Exact edit distance exceeds MAX_EDIT_DISTANCE; degrade cleanly in O(n + m) time.
  return [
    { type: 'delete', value: aLines.join('\n') },
    { type: 'add', value: bLines.join('\n') },
  ];
}

function backtrack(
  trace: Int32Array[],
  a: string[],
  b: string[],
  d: number,
): DiffChunk[] {
  let x = a.length;
  let y = b.length;
  const rawOps: DiffChunk[] = [];

  for (let step = d; step >= 0; step--) {
    const slice = trace[step];
    const k = x - y;
    const readV = (diag: number) => slice[diag + step];

    let prevK: number;
    if (k === -step || (k !== step && readV(k - 1) < readV(k + 1))) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }

    const prevX = step === 0 ? 0 : readV(prevK);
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
  return rawOps;
}
