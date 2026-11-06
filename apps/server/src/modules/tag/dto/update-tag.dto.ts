import { IsOptional, IsString, MaxLength } from 'class-validator';
import { UpdateTagDto } from '@syncnote/shared';

export class UpdateTagRequestDto implements UpdateTagDto {
  @IsOptional()
  @IsString({ message: '标签名称必须为字符串' })
  @MaxLength(50, { message: '标签名称不能超过 50 个字符' })
  name?: string;

  @IsOptional()
  @IsString({ message: '标签颜色必须为字符串' })
  @MaxLength(20, { message: '标签颜色不能超过 20 个字符' })
  color?: string;
}
