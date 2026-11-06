import { BadRequestException } from '@nestjs/common';
import { LexoRankService } from '../../src/modules/tree/lexorank.service';

describe('LexoRankService (COMP-01 Base-36 Infinite Precision Ordering)', () => {
  let service: LexoRankService;

  beforeEach(() => {
    service = new LexoRankService();
  });

  describe('Basic Scenarios (Head, Tail, Mid, Initial)', () => {
    it('returns default initial rank when neither prev nor next is provided', () => {
      const rank = service.generateBetween();
      expect(rank).toBe('h00000');
    });

    it('supports head insertion: generates rank strictly smaller than nextRank', () => {
      const head = service.generateBetween(null, 'h00000');
      expect(head < 'h00000').toBe(true);
      expect(head).not.toContain(':');
    });

    it('supports tail append: generates rank strictly greater than prevRank', () => {
      const tail = service.generateBetween('h00000', null);
      expect(tail > 'h00000').toBe(true);
      expect(tail).not.toContain(':');
    });

    it('supports middle insertion: generates rank strictly between prev and next', () => {
      const mid = service.generateBetween('a', 'c');
      expect(mid).toBe('b');
      expect('a' < mid && mid < 'c').toBe(true);
    });

    it('correctly bisects adjacent characters without colon', () => {
      const mid = service.generateBetween('a', 'b');
      expect(mid).toBe('ai');
      expect('a' < mid && mid < 'b').toBe(true);
      expect(mid).not.toContain(':');
    });

    it('handles legacy 0|...:, 1|...:, 2|...: strings and strips colons and whitespace cleanly', () => {
      const mid0 = service.generateBetween('0|100000:', '0|200000:');
      expect(mid0).not.toContain(':');
      expect(mid0).not.toContain('|');
      expect('100000' < mid0 && mid0 < '200000').toBe(true);

      const mid1 = service.generateBetween(' 1|100000: ', ' 2|200000: ');
      expect(mid1).not.toContain(':');
      expect(mid1).not.toContain('|');
      expect('100000' < mid1 && mid1 < '200000').toBe(true);
    });

    it('throws BadRequestException if prevRank >= nextRank', () => {
      expect(() => service.generateBetween('b', 'a')).toThrow(BadRequestException);
      expect(() => service.generateBetween('same', 'same')).toThrow(BadRequestException);
    });

    it('throws BadRequestException when rank contains invalid non-Base-36 characters', () => {
      expect(() => service.generateBetween('invalid!', 'zzzz')).toThrow(BadRequestException);
      expect(() => service.generateBetween('100', '200#')).toThrow(BadRequestException);
    });

    it('handles all-zero strings correctly in generateBefore', () => {
      const beforeSixZeros = service.generateBetween(null, '000000');
      expect(beforeSixZeros < '000000').toBe(true);
      expect(beforeSixZeros).toBe('00000');

      expect(() => service.generateBetween(null, '0')).toThrow(BadRequestException);
    });

    it('handles zero-extension boundary cases in generateMid correctly', () => {
      const mid = service.generateBetween('a', 'a00');
      expect(mid).toBe('a0');
      expect('a' < mid && mid < 'a00').toBe(true);

      expect(() => service.generateBetween('a', 'a0')).toThrow(BadRequestException);
      expect(() => service.generateBetween('a0', 'a00')).toThrow(BadRequestException);
    });

    it('calculateMidRank alias works identically to generateBetween', () => {
      const r1 = service.generateBetween('100', '200');
      const r2 = service.calculateMidRank('100', '200');
      expect(r1).toBe(r2);
    });
  });

  describe('Tree Cycle Validation (validateCycle)', () => {
    it('allows valid moves where target parent path does not include movingDocId', () => {
      expect(() =>
        service.validateCycle('/root-id/folder-a/folder-b/', 'doc-target'),
      ).not.toThrow();
    });

    it('throws BadRequestException when moving doc into its own descendant', () => {
      expect(() =>
        service.validateCycle('/root-id/folder-a/doc-moving/child-1/', 'doc-moving'),
      ).toThrow(BadRequestException);
    });

    it('throws BadRequestException when moving doc directly under itself', () => {
      expect(() =>
        service.validateCycle('/root-id/doc-moving/', 'doc-moving'),
      ).toThrow(BadRequestException);
    });
  });

  describe('High-Frequency Stress Test: 100 Consecutive Same-Position Insertions', () => {
    it('100 consecutive head insertions strictly maintain monotonic order without collision', () => {
      const count = 100;
      const ranks: string[] = [];
      let currentHead = 'h00000';

      for (let i = 0; i < count; i++) {
        const newHead = service.generateBetween(null, currentHead);
        expect(newHead < currentHead).toBe(true);
        expect(newHead).not.toContain(':');
        ranks.unshift(newHead); // Keep in ascending order
        currentHead = newHead;
      }

      // Verify no duplicates
      const uniqueSet = new Set(ranks);
      expect(uniqueSet.size).toBe(count);

      // Verify strict monotonicity in standard ASCII / SQL ORDER BY rank ASC order
      const sorted = [...ranks].sort();
      expect(ranks).toEqual(sorted);
    });

    it('100 consecutive tail append insertions strictly maintain monotonic order without collision', () => {
      const count = 100;
      const ranks: string[] = [];
      let currentTail = '100000';

      for (let i = 0; i < count; i++) {
        const newTail = service.generateBetween(currentTail, null);
        expect(newTail > currentTail).toBe(true);
        expect(newTail).not.toContain(':');
        ranks.push(newTail);
        currentTail = newTail;
      }

      const uniqueSet = new Set(ranks);
      expect(uniqueSet.size).toBe(count);

      const sorted = [...ranks].sort();
      expect(ranks).toEqual(sorted);
    });

    it('100 consecutive insertions between the left boundary and the latest insertion (left-focused squeeze)', () => {
      const count = 100;
      const leftBoundary = '100000';
      let rightBoundary = '200000';
      const inserted: string[] = [];

      for (let i = 0; i < count; i++) {
        const mid = service.generateBetween(leftBoundary, rightBoundary);
        expect(leftBoundary < mid).toBe(true);
        expect(mid < rightBoundary).toBe(true);
        expect(mid).not.toContain(':');

        inserted.push(mid);
        rightBoundary = mid; // Continuously insert between left and the newest mid
      }

      // inserted[0] > inserted[1] > inserted[2] ...
      const uniqueSet = new Set(inserted);
      expect(uniqueSet.size).toBe(count);

      // Reversing inserted gives ascending order
      const ascending = [...inserted].reverse();
      const sorted = [...ascending].sort();
      expect(ascending).toEqual(sorted);
    });

    it('100 consecutive insertions between the latest insertion and the right boundary (right-focused squeeze)', () => {
      const count = 100;
      let leftBoundary = '100000';
      const rightBoundary = '200000';
      const inserted: string[] = [];

      for (let i = 0; i < count; i++) {
        const mid = service.generateBetween(leftBoundary, rightBoundary);
        if (!(leftBoundary < mid && mid < rightBoundary)) {
          console.error(`FAILED AT ${i}: left=${leftBoundary}, mid=${mid}, right=${rightBoundary}`);
        }
        expect(leftBoundary < mid).toBe(true);
        expect(mid < rightBoundary).toBe(true);
        expect(mid).not.toContain(':');

        inserted.push(mid);
        leftBoundary = mid; // Continuously insert between newest mid and right
      }

      const uniqueSet = new Set(inserted);
      expect(uniqueSet.size).toBe(count);

      const sorted = [...inserted].sort();
      expect(inserted).toEqual(sorted);
    });

    it('100 arbitrary random position insertions maintain strictly monotonic list', () => {
      const list: string[] = [service.generateBetween()]; // starts with ['h00000']
      const count = 100;

      for (let i = 0; i < count; i++) {
        // pick random insertion point from 0 to list.length
        const insertIdx = Math.floor(Math.random() * (list.length + 1));
        const prev = insertIdx > 0 ? list[insertIdx - 1] : null;
        const next = insertIdx < list.length ? list[insertIdx] : null;

        const rank = service.generateBetween(prev, next);
        expect(rank).not.toContain(':');
        if (prev) expect(prev < rank).toBe(true);
        if (next) expect(rank < next).toBe(true);

        list.splice(insertIdx, 0, rank);
      }

      expect(list.length).toBe(count + 1);
      const uniqueSet = new Set(list);
      expect(uniqueSet.size).toBe(list.length);

      const sorted = [...list].sort();
      expect(list).toEqual(sorted);
    });
  });
});
