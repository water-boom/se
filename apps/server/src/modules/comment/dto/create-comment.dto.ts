import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { CreateCommentDto } from '@syncnote/shared';

export class CreateCommentRequestDto implements CreateCommentDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  shareAccessToken?: string;

  @IsString()
  @IsNotEmpty({ message: '评论内容不能为空' })
  @MaxLength(20000, { message: '评论内容不能超过 20000 个字符' })
  content: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64, { message: '锚点标识不能超过 64 个字符' })
  anchorMarkId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50, { message: '访客昵称不能超过 50 个字符' })
  guestName?: string | null;
}
