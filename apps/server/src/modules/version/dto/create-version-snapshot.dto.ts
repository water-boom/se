import { IsOptional, IsString, MaxLength } from 'class-validator';
import { CreateVersionSnapshotDto } from '@syncnote/shared';

export class CreateVersionSnapshotRequestDto implements CreateVersionSnapshotDto {
  @IsOptional()
  @IsString({ message: '版本备注必须为字符串' })
  @MaxLength(255, { message: '版本备注不能超过 255 字符' })
  changeNote?: string;
}
