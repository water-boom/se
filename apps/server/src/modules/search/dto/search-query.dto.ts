import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { SearchQueryDto, SearchSortOrder } from '@syncnote/shared';

function trimOrUndefined(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export class SearchQueryRequestDto implements SearchQueryDto {
  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @Type(() => Number)
  @IsInt({ message: 'limit 必须为整数' })
  @Min(1, { message: 'limit 至少为 1' })
  @Max(50, { message: 'limit 最大为 50' })
  limit?: number;

  @IsOptional()
  @Transform(({ value }) => trimOrUndefined(value))
  @IsString()
  tagId?: string;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return value;
  })
  @IsBoolean({ message: 'isLocked 必须为布尔值' })
  isLocked?: boolean;

  @IsOptional()
  @Transform(({ value }) => trimOrUndefined(value))
  @IsString()
  createdBy?: string;

  @IsOptional()
  @Transform(({ value }) => trimOrUndefined(value))
  @IsISO8601({ strict: true }, { message: 'updatedAfter 必须为有效的 ISO-8601 日期' })
  updatedAfter?: string;

  @IsOptional()
  @Transform(({ value }) => trimOrUndefined(value))
  @IsISO8601({ strict: true }, { message: 'updatedBefore 必须为有效的 ISO-8601 日期' })
  updatedBefore?: string;

  @IsOptional()
  @Transform(({ value }) => trimOrUndefined(value))
  @IsIn(['relevance', 'updated_desc', 'updated_asc'], {
    message: 'sort 仅支持 relevance、updated_desc 或 updated_asc',
  })
  sort?: SearchSortOrder;
}
