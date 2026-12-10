import { BadRequestException, Injectable } from '@nestjs/common';
import { generateRankBetween, INITIAL_RANK } from '@syncnote/shared';

@Injectable()
export class LexoRankService {
  public readonly INITIAL_RANK = INITIAL_RANK;

  public generateBetween(prevRank?: string | null, nextRank?: string | null): string {
    try {
      return generateRankBetween(prevRank, nextRank);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw new BadRequestException(error.message);
    }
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
}
