import { IsISO8601, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';
import { UpdateDocumentMetaDto } from '@syncnote/shared';

export class UpdateDocumentMetaRequestDto implements UpdateDocumentMetaDto {
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString({ message: '文档图标必须为字符串' })
  @MaxLength(50, { message: '图标标识不能超过 50 个字符' })
  icon?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString({ message: '文档封面必须为字符串' })
  @MaxLength(512, { message: '封面地址不能超过 512 个字符' })
  cover?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({ strict: true }, { message: '复审时间必须为有效的 ISO 8601 日期字符串' })
  reviewAt?: string | null;
}
