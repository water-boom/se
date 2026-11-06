import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ReorderFavoritesDto } from '@syncnote/shared';

export class ReorderFavoritesRequestDto implements ReorderFavoritesDto {
  @IsNotEmpty({ message: '收藏记录 ID 不能为空' })
  @IsString({ message: '收藏记录 ID 必须为字符串' })
  favoriteId: string;

  @IsOptional()
  @IsString({ message: 'prevRank 必须为字符串' })
  prevRank?: string;

  @IsOptional()
  @IsString({ message: 'nextRank 必须为字符串' })
  nextRank?: string;
}
