import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { CreateCommentDto } from '@syncnote/shared';

export class CreateCommentRequestDto implements CreateCommentDto {
  @IsString()
  @IsNotEmpty({ message: '评论内容不能为空' })
  content: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsString()
  anchorMarkId?: string | null;
}
