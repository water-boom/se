import { IsNotEmpty, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { CreateWorkspaceDto } from '@syncnote/shared';

export class CreateWorkspaceRequestDto implements CreateWorkspaceDto {
  @IsString({ message: '工作空间名称必须为字符串' })
  @IsNotEmpty({ message: '工作空间名称不能为空' })
  @MaxLength(100, { message: '工作空间名称不能超过 100 字符' })
  name: string;

  @IsString({ message: 'Slug 必须为字符串' })
  @IsNotEmpty({ message: 'Slug 不能为空' })
  @Length(3, 30, { message: 'Slug 长度必须在 3 到 30 个字符之间' })
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    message: 'Slug 仅支持小写字母、数字和中划线 (-)，且不能以中划线开头或结尾',
  })
  slug: string;

  @IsOptional()
  @IsString({ message: '图标标识必须为字符串' })
  @MaxLength(50, { message: '图标标识不能超过 50 字符' })
  icon?: string;
}
