import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { DuplicateDocumentDto } from '@syncnote/shared';

export class DuplicateDocumentRequestDto implements DuplicateDocumentDto {
  @IsOptional()
  @IsBoolean({ message: 'includeChildren 必须为布尔值' })
  includeChildren?: boolean;

  @IsOptional()
  @IsString({ message: '页面标题必须为字符串' })
  @MaxLength(200, { message: '页面标题不能超过 200 个字符' })
  title?: string;
}
