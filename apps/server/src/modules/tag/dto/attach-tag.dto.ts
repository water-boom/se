import { IsNotEmpty, IsString } from 'class-validator';
import { AttachTagDto } from '@syncnote/shared';

export class AttachTagRequestDto implements AttachTagDto {
  @IsNotEmpty({ message: '标签 ID 不能为空' })
  @IsString({ message: '标签 ID 必须为字符串' })
  tagId: string;
}
