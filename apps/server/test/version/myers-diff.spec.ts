import { myersDiff, type DiffChunk } from '../../src/modules/version/myers-diff';

function reconstructSource(chunks: DiffChunk[]): string {
  return chunks
    .filter((c) => c.type === 'retain' || c.type === 'delete')
    .map((c) => c.value)
    .join('\n');
}

function reconstructTarget(chunks: DiffChunk[]): string {
  return chunks
    .filter((c) => c.type === 'retain' || c.type === 'add')
    .map((c) => c.value)
    .join('\n');
}

function assertDiffInvariants(a: string, b: string, chunks: DiffChunk[]) {
  expect(reconstructSource(chunks)).toBe(a);
  expect(reconstructTarget(chunks)).toBe(b);
  for (let i = 1; i < chunks.length; i++) {
    expect(chunks[i]!.type).not.toBe(chunks[i - 1]!.type);
  }
}

describe('myersDiff mathematical invariants & complexity', () => {
  it('preserves exact round-trip reconstruction and coalescing across randomized edits', () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const alphabet = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', ''];
    for (let trial = 0; trial < 100; trial++) {
      const n = Math.floor(rand() * 25);
      const m = Math.floor(rand() * 25);
      const a = Array.from({ length: n }, () => alphabet[Math.floor(rand() * alphabet.length)]).join('\n');
      const b = Array.from({ length: m }, () => alphabet[Math.floor(rand() * alphabet.length)]).join('\n');
      const chunks = myersDiff(a, b);
      assertDiffInvariants(a, b, chunks);
    }
  });

  it('handles localized edits on large documents and full rewrites without stalling', () => {
    const base = Array.from({ length: 2000 }, (_, i) => `line ${i}`);
    const edited = [...base];
    edited[1000] = 'LINE 1000 MODIFIED';
    const a = base.join('\n');
    const b = edited.join('\n');
    const chunks = myersDiff(a, b);
    assertDiffInvariants(a, b, chunks);
    expect(chunks).toHaveLength(4);

    // Full rewrite exceeding MAX_EDIT_DISTANCE degrades gracefully while keeping exact reconstruction
    const bigA = Array.from({ length: 1000 }, (_, i) => `old ${i}`).join('\n');
    const bigB = Array.from({ length: 1000 }, (_, i) => `new ${i}`).join('\n');
    const bigChunks = myersDiff(bigA, bigB);
    assertDiffInvariants(bigA, bigB, bigChunks);
  });
});
