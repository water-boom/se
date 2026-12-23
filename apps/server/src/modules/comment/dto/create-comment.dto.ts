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
  content: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsString()
  anchorMarkId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50, { message: '访客昵称不能超过 50 个字符' })
  guestName?: string | null;
}
