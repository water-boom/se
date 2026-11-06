import { BadRequestException, Injectable } from '@nestjs/common';

@Injectable()
export class LexoRankService {
  private readonly BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';
  public readonly INITIAL_RANK = 'h00000';

  /**
   * 计算介于 prevRank 与 nextRank 之间的中间 Rank 字符串 (Base-36 算法)
   * 严格保证在数据库中 ORDER BY rank ASC (ASCII / 字典序) 下满足：
   * prevRank < midRank < nextRank
   */
  public generateBetween(prevRank?: string | null, nextRank?: string | null): string {
    const prev = this.cleanRank(prevRank);
    const next = this.cleanRank(nextRank);

    // 1. 两端皆空：返回默认中值初始 Rank
    if (!prev && !next) {
      return this.INITIAL_RANK;
    }

    // 2. 仅有 nextRank：首部插入 (生成严格小于 next 的 rank)
    if (!prev && next) {
      const result = this.generateBefore(next);
      this.assertMonotonic(prev, next, result);
      return result;
    }

    // 3. 仅有 prevRank：尾部追加 (生成严格大于 prev 的 rank)
    if (prev && !next) {
      const result = this.generateAfter(prev);
      this.assertMonotonic(prev, next, result);
      return result;
    }

    // 4. 居中插入：prev < mid < next
    if (prev >= next) {
      throw new BadRequestException(`prevRank (${prev}) 必须严格小于 nextRank (${next})`);
    }

    const result = this.generateMid(prev, next);
    this.assertMonotonic(prev, next, result);
    return result;
  }

  /**
   * 别名方法，完全兼容设计文档命名
   */
  public calculateMidRank(prevRank?: string | null, nextRank?: string | null): string {
    return this.generateBetween(prevRank, nextRank);
  }

  /**
   * 树节点防环阻断校验
   * 严禁将页面移动到其自身或其任意子孙节点下方
   */
  public validateCycle(movingDocId: string, targetParentPath: string): void;
  public validateCycle(targetParentPath: string, movingDocId: string): void;
  public validateCycle(arg1: string, arg2: string): void {
    if (!arg1 || !arg2) return;

    if (arg1 === arg2) {
      throw new BadRequestException('禁止将页面移动到其自身或其子孙节点下方（环路阻断）');
    }

    let movingDocId: string;
    let targetParentPath: string;

    if (arg1.includes('/')) {
      targetParentPath = arg1;
      movingDocId = arg2;
    } else {
      movingDocId = arg1;
      targetParentPath = arg2;
    }

    const ancestorIds = targetParentPath.split('/').filter(Boolean);
    if (ancestorIds.includes(movingDocId) || targetParentPath.includes(`/${movingDocId}/`)) {
      throw new BadRequestException('禁止将页面移动到其自身或其子孙节点下方（环路阻断）');
    }
  }

  private cleanRank(r?: string | null): string {
    if (!r) return '';
    const trimmed = r.trim().toLowerCase();
    const cleaned = trimmed.replace(/^[0-9a-z]+\|/, '').replace(/:/g, '');
    if (cleaned && !/^[0-9a-z]+$/.test(cleaned)) {
      throw new BadRequestException(`Rank 字符串包含非 Base-36 字符: "${r}"`);
    }
    return cleaned;
  }

  private assertMonotonic(prev: string, next: string, result: string): void {
    if (prev && result <= prev) {
      throw new BadRequestException(`生成的 rank (${result}) 必须严格大于 prevRank (${prev})`);
    }
    if (next && result >= next) {
      throw new BadRequestException(`生成的 rank (${result}) 必须严格小于 nextRank (${next})`);
    }
  }

  private charToVal(c: string): number {
    const idx = this.BASE36.indexOf(c);
    return idx >= 0 ? idx : 0;
  }

  private valToChar(v: number): string {
    return this.BASE36[v] || '0';
  }

  private generateBefore(next: string): string {
    let i = 0;
    while (i < next.length && next[i] === '0') {
      i++;
    }
    if (i === next.length) {
      // next 全为 0
      if (next.length > 1) {
        return next.slice(0, next.length - 1);
      }
      throw new BadRequestException('无法在最小边界前插入，请执行空间排序权重重平衡');
    }

    const nVal = this.charToVal(next[i]!);
    if (nVal > 1) {
      const mid = Math.floor(nVal / 2);
      return next.slice(0, i) + this.valToChar(mid);
    } else {
      // nVal === 1 ('1')，在 '0' 与 '1' 之间折半：追加 '0' 并取 36 的中位 'i'
      return next.slice(0, i) + '0i';
    }
  }

  private generateAfter(prev: string): string {
    // 从最后一位尝试步进增长
    const lastChar = prev[prev.length - 1]!;
    const lastVal = this.charToVal(lastChar);
    if (lastVal < 35) {
      const mid = Math.floor((lastVal + 36) / 2);
      return prev.slice(0, -1) + this.valToChar(mid);
    } else {
      // 末位已是 'z'，追加 'i' (在 ASCII 字典序下 prev < prev + 'i')
      return prev + 'i';
    }
  }

  private generateMid(prev: string, next: string): string {
    // 边界特例：next 仅在 prev 后面连续追加 '0'（如 prev='a', next='a0' 或 'a00'）
    if (next.startsWith(prev) && /^0+$/.test(next.slice(prev.length))) {
      const numZeros = next.length - prev.length;
      if (numZeros <= 1) {
        throw new BadRequestException(`无法在边界 (${prev}) 与 (${next}) 之间生成新的 Rank，请触发空间重平衡`);
      }
      return prev + '0'.repeat(Math.floor(numZeros / 2));
    }

    let i = 0;
    let prefix = '';

    while (true) {
      const pVal = i < prev.length ? this.charToVal(prev[i]!) : 0;
      const nVal = i < next.length ? this.charToVal(next[i]!) : 36;

      if (pVal === nVal) {
        prefix += this.valToChar(pVal);
        i++;
        continue;
      }

      const diff = nVal - pVal;

      if (diff > 1) {
        const midVal = pVal + Math.floor(diff / 2);
        return prefix + this.valToChar(midVal);
      }

      // diff === 1: 紧邻字符，锁定当前前缀，探测后续更深位
      prefix += this.valToChar(pVal);
      i++;

      while (true) {
        const nextP = i < prev.length ? this.charToVal(prev[i]!) : 0;
        const isPrefixOfNext = next.startsWith(prefix);
        const nextN = isPrefixOfNext && i < next.length ? this.charToVal(next[i]!) : 36;

        const subDiff = nextN - nextP;

        if (subDiff > 1) {
          const midVal = nextP + Math.floor(subDiff / 2);
          return prefix + this.valToChar(midVal);
        }

        prefix += this.valToChar(nextP);
        i++;
      }
    }
  }
}
