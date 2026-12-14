import { IsISO8601, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';
import { LockDocumentDto } from '@syncnote/shared';

export class LockDocumentRequestDto implements LockDocumentDto {
  @IsOptional()
  @IsString({ message: '锁定说明必须为字符串' })
  @MaxLength(255, { message: '锁定说明不能超过 255 字符' })
  reason?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({ strict: true }, { message: '复审时间必须为有效的 ISO 8601 日期字符串' })
  reviewAt?: string | null;
}
