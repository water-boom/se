import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { Type } from 'class-transformer';
import { SearchQueryDto } from '@syncnote/shared';

export class SearchQueryRequestDto implements SearchQueryDto {
  @IsString()
  @IsNotEmpty({ message: '检索关键词不能为空' })
  q: string;

  @IsOptional()
  @Type(() => Number)
  limit?: number;
}
