import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  AttachmentCategory,
  AttachmentScope,
  WorkspaceAttachmentQueryDto,
} from '@syncnote/shared';

function trimOrUndefined(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export class WorkspaceAttachmentQueryRequestDto
  implements WorkspaceAttachmentQueryDto
{
  @IsOptional()
  @Transform(({ value }) => trimOrUndefined(value))
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(({ value }) => trimOrUndefined(value))
  @IsIn(['all', 'document', 'image', 'spreadsheet', 'archive', 'other'], {
    message: 'category 必须为有效的附件分类',
  })
  category?: AttachmentCategory;

  @IsOptional()
  @Transform(({ value }) => trimOrUndefined(value))
  @IsIn(['all', 'shared', 'document'], {
    message: 'scope 必须为 all、shared 或 document',
  })
  scope?: AttachmentScope;

  @IsOptional()
  @Transform(({ value }) => trimOrUndefined(value))
  @IsString()
  uploaderId?: string;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @Type(() => Number)
  @IsInt({ message: 'limit 必须为整数' })
  @Min(1, { message: 'limit 至少为 1' })
  @Max(200, { message: 'limit 最大为 200' })
  limit?: number;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @Type(() => Number)
  @IsInt({ message: 'offset 必须为整数' })
  @Min(0, { message: 'offset 不能为负数' })
  offset?: number;
}
