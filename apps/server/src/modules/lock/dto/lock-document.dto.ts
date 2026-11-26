import { IsOptional, IsString, MaxLength } from 'class-validator';
import { LockDocumentDto } from '@syncnote/shared';

export class LockDocumentRequestDto implements LockDocumentDto {
  @IsOptional()
  @IsString({ message: '锁定说明必须为字符串' })
  @MaxLength(255, { message: '锁定说明不能超过 255 字符' })
  reason?: string;
}
