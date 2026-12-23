const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';
export const INITIAL_RANK = 'h00000';

/**
 * 生成介于两相邻 rank 之间的 Base-36 排序键，满足字典序 prev < mid < next。
 */
export function generateRankBetween(prevRank?: string | null, nextRank?: string | null): string {
  const prev = normalizeRank(prevRank);
  const next = normalizeRank(nextRank);

  // 两端均为空时返回初始权重
  if (!prev && !next) {
    return INITIAL_RANK;
  }

  // 生成小于 next 的权重
  if (!prev && next) {
    const result = generateBefore(next);
    assertMonotonic(prev, next, result);
    return result;
  }

  // 生成大于 prev 的权重
  if (prev && !next) {
    const result = generateAfter(prev);
    assertMonotonic(prev, next, result);
    return result;
  }

  if (prev >= next) {
    throw new RangeError(`prevRank (${prev}) 必须严格小于 nextRank (${next})`);
  }

  const result = generateMid(prev, next);
  assertMonotonic(prev, next, result);
  return result;
}

export function normalizeRank(r?: string | null): string {
  if (!r) return '';
  const trimmed = r.trim().toLowerCase();
  const cleaned = trimmed.replace(/^[0-9a-z]+\|/, '').replace(/:/g, '');
  if (cleaned && !/^[0-9a-z]+$/.test(cleaned)) {
    throw new RangeError(`Rank 字符串包含非 Base-36 字符: "${r}"`);
  }
  return cleaned;
}

function assertMonotonic(prev: string, next: string, result: string): void {
  if (prev && result <= prev) {
    throw new RangeError(`生成的 rank (${result}) 必须严格大于 prevRank (${prev})`);
  }
  if (next && result >= next) {
    throw new RangeError(`生成的 rank (${result}) 必须严格小于 nextRank (${next})`);
  }
}

function charToVal(c: string): number {
  const idx = BASE36.indexOf(c);
  return idx >= 0 ? idx : 0;
}

function valToChar(v: number): string {
  return BASE36[v] || '0';
}

function generateBefore(next: string): string {
  let i = 0;
  while (i < next.length && next[i] === '0') {
    i++;
  }
  if (i === next.length) {
    // next 全为 0
    if (next.length > 1) {
      return next.slice(0, next.length - 1);
    }
    throw new RangeError('无法在最小边界前插入，请执行空间排序权重重平衡');
  }

  const nVal = charToVal(next[i]!);
  if (nVal > 1) {
    const mid = Math.floor(nVal / 2);
    return next.slice(0, i) + valToChar(mid);
  } else {
    // '0' 与 '1' 之间折半时补 '0' 并取 36 的中位 'i'
    return next.slice(0, i) + '0i';
  }
}

function generateAfter(prev: string): string {
  const lastChar = prev[prev.length - 1]!;
  const lastVal = charToVal(lastChar);
  if (lastVal < 35) {
    const mid = Math.floor((lastVal + 36) / 2);
    return prev.slice(0, -1) + valToChar(mid);
  } else {
    // 末位达上限 'z' 时追加 'i' 保持单调递增
    return prev + 'i';
  }
}

function generateMid(prev: string, next: string): string {
  // 处理 next 为 prev 后缀全零的边界特例
  if (next.startsWith(prev) && /^0+$/.test(next.slice(prev.length))) {
    const numZeros = next.length - prev.length;
    if (numZeros <= 1) {
      throw new RangeError(`无法在边界 (${prev}) 与 (${next}) 之间生成新的 Rank，请触发空间重平衡`);
    }
    return prev + '0'.repeat(Math.floor(numZeros / 2));
  }

  let i = 0;
  let prefix = '';

  while (true) {
    const pVal = i < prev.length ? charToVal(prev[i]!) : 0;
    const nVal = i < next.length ? charToVal(next[i]!) : 36;

    if (pVal === nVal) {
      prefix += valToChar(pVal);
      i++;
      continue;
    }

    const diff = nVal - pVal;

    if (diff > 1) {
      const midVal = pVal + Math.floor(diff / 2);
      return prefix + valToChar(midVal);
    }

    // 紧邻字符时锁定当前前缀并向更深位探测
    prefix += valToChar(pVal);
    i++;

    while (true) {
      const nextP = i < prev.length ? charToVal(prev[i]!) : 0;
      const isPrefixOfNext = next.startsWith(prefix);
      const nextN = isPrefixOfNext && i < next.length ? charToVal(next[i]!) : 36;

      const subDiff = nextN - nextP;

      if (subDiff > 1) {
        const midVal = nextP + Math.floor(subDiff / 2);
        return prefix + valToChar(midVal);
      }

      prefix += valToChar(nextP);
      i++;
    }
  }
}

/**
 * 为 count 个同级节点生成字典序严格递增、无冒号、最小等长且间距最大化的 Base-36 排序键，
 * 用于在频繁头/尾/同点插入导致长度接近字段上限时执行空间重平衡。
 */
export function generateBalancedRanks(count: number): string[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`count 必须为非负整数，收到: ${count}`);
  }
  if (count === 0) return [];

  const base = 36n;
  const slots = BigInt(count) + 1n;
  // 选择最小长度 L >= 6，满足 36^L > count + 1（并保留至少 2 倍空间余量便于后续插入）
  let length = 6;
  let capacity = base ** BigInt(length);
  while (capacity <= slots * 2n) {
    length++;
    capacity *= base;
  }

  const step = capacity / slots;
  const ranks: string[] = [];
  for (let i = 1; i <= count; i++) {
    const value = step * BigInt(i);
    ranks.push(value.toString(36).padStart(length, '0'));
  }
  return ranks;
}
