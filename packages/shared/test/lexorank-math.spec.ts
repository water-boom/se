import { describe, expect, it } from 'vitest';
import {
  generateBalancedRanks,
  generateRankBetween,
  normalizeRank,
} from '../src/lexorank.js';

describe('LexoRank mathematical properties', () => {
  it('generates strictly ascending, colon-free, gap-preserving balanced ranks', () => {
    expect(generateBalancedRanks(0)).toEqual([]);
    for (const count of [1, 2, 10, 100, 1000]) {
      const ranks = generateBalancedRanks(count);
      expect(ranks).toHaveLength(count);
      const unique = new Set(ranks);
      expect(unique.size).toBe(count);

      for (let i = 0; i < ranks.length; i++) {
        expect(ranks[i]).toMatch(/^[0-9a-z]+$/);
        if (i > 0) {
          expect(ranks[i - 1]! < ranks[i]!).toBe(true);
          // Every adjacent pair must leave room for insertion.
          const mid = generateRankBetween(ranks[i - 1]!, ranks[i]!);
          expect(ranks[i - 1]! < mid && mid < ranks[i]!).toBe(true);
        }
      }
    }
  });

  it('rejects negative or non-integer counts', () => {
    expect(() => generateBalancedRanks(-1)).toThrow(RangeError);
    expect(() => generateBalancedRanks(1.5)).toThrow(RangeError);
  });

  it('handles before/after bounds and normalizes legacy colon ranks', () => {
    const first = generateRankBetween(undefined, 'n00000');
    const last = generateRankBetween('n00000', undefined);
    expect(first < 'n00000').toBe(true);
    expect(last > 'n00000').toBe(true);
    expect(normalizeRank('0|hzzzzz:')).toMatch(/^[0-9a-z]+$/);
    expect(normalizeRank('0|hzzzzz:')).not.toContain(':');
    expect(() => generateRankBetween('z', 'a')).toThrow();
  });
});
