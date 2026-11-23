import { BadRequestException, Injectable } from '@nestjs/common';

@Injectable()
export class LexoRankService {
  private readonly BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';
  public readonly INITIAL_RANK = 'h00000';

  /**
   * 生成介于两相邻 rank 之间的 Base-36 排序键，满足字典序 prev < mid < next。
   */
  public generateBetween(prevRank?: string | null, nextRank?: string | null): string {
    const prev = this.cleanRank(prevRank);
    const next = this.cleanRank(nextRank);

    // 两端均为空时返回初始权重
    if (!prev && !next) {
      return this.INITIAL_RANK;
    }

    // 生成小于 next 的权重
    if (!prev && next) {
      const result = this.generateBefore(next);
      this.assertMonotonic(prev, next, result);
      return result;
    }

    // 生成大于 prev 的权重
    if (prev && !next) {
      const result = this.generateAfter(prev);
      this.assertMonotonic(prev, next, result);
      return result;
    }

    if (prev >= next) {
      throw new BadRequestException(`prevRank (${prev}) 必须严格小于 nextRank (${next})`);
    }

    const result = this.generateMid(prev, next);
    this.assertMonotonic(prev, next, result);
    return result;
  }

  public calculateMidRank(prevRank?: string | null, nextRank?: string | null): string {
    return this.generateBetween(prevRank, nextRank);
  }

  /**
   * 检查移动目标路径是否构成环路。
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
      // '0' 与 '1' 之间折半时补 '0' 并取 36 的中位 'i'
      return next.slice(0, i) + '0i';
    }
  }

  private generateAfter(prev: string): string {
    const lastChar = prev[prev.length - 1]!;
    const lastVal = this.charToVal(lastChar);
    if (lastVal < 35) {
      const mid = Math.floor((lastVal + 36) / 2);
      return prev.slice(0, -1) + this.valToChar(mid);
    } else {
      // 末位达上限 'z' 时追加 'i' 保持单调递增
      return prev + 'i';
    }
  }

  private generateMid(prev: string, next: string): string {
    // 处理 next 为 prev 后缀全零的边界特例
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

      // 紧邻字符时锁定当前前缀并向更深位探测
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
