import { BadRequestException, Injectable } from '@nestjs/common';

@Injectable()
export class LexoRankService {
  private readonly BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';
  public readonly INITIAL_RANK = 'h00000';
  public readonly MAX_RANK_LENGTH = 64;

  /**
   * 计算介于 prevRank 与 nextRank 之间的中间 Rank 字符串 (Base-36 算法)
   * 严格保证在数据库中 ORDER BY rank ASC (ASCII / 字典序) 下满足：
   * prevRank < midRank < nextRank
   */
  public generateBetween(prevRank?: string | null, nextRank?: string | null): string {
    const prev = this.cleanRank(prevRank);
    const next = this.cleanRank(nextRank);

    let result = '';

    // 1. 两端皆空：返回默认中值初始 Rank
    if (!prev && !next) {
      result = this.INITIAL_RANK;
    } else if (!prev && next) {
      // 2. 仅有 nextRank：首部插入 (生成严格小于 next 的 rank)
      result = this.generateBefore(next);
    } else if (prev && !next) {
      // 3. 仅有 prevRank：尾部追加 (生成严格大于 prev 的 rank)
      result = this.generateAfter(prev);
    } else {
      // 4. 居中插入：prev < mid < next
      if (prev >= next) {
        throw new BadRequestException(`prevRank (${prev}) 必须严格小于 nextRank (${next})`);
      }
      result = this.generateMid(prev, next);
    }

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
    return r.replace(/^0\|/, '').replace(/:/g, '').trim().toLowerCase();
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
      // next 全为 0:
      // 在字典序中，缩短前缀即可获得更小字符串（例如 '0000' < '00000'）
      if (next.length > 1) {
        return next.slice(0, next.length - 1);
      }
      throw new BadRequestException('已触达 Rank 字典序绝对下界，无法继续前置插入，请触发重平衡');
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
    // 检测全 0 扩展边界（例如 prev = 'h00000', next = 'h000000'）
    if (next.startsWith(prev) && /^0+$/.test(next.slice(prev.length))) {
      throw new BadRequestException(`区间 [${prev}, ${next}] 字典序空间已耗尽，请触发同级子节点重平衡`);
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

  private assertMonotonic(prev: string, next: string, result: string): void {
    if (result.length > this.MAX_RANK_LENGTH) {
      throw new BadRequestException(
        `Rank 长度 (${result.length}) 超过数据库最大存储上限 (${this.MAX_RANK_LENGTH} 字符)，请触发重平衡`,
      );
    }
    if (prev && result <= prev) {
      throw new BadRequestException(`生成异常: 计算出的 Rank (${result}) 未严格大于 prevRank (${prev})`);
    }
    if (next && result >= next) {
      throw new BadRequestException(`生成异常: 计算出的 Rank (${result}) 未严格小于 nextRank (${next})`);
    }
  }
}
