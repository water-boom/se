import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { UpdateProfileDto } from '@syncnote/shared';

export class UpdateProfileRequestDto implements UpdateProfileDto {
  @IsOptional()
  @IsString({ message: '用户名必须为字符串' })
  @MinLength(1, { message: '用户名不能为空' })
  @MaxLength(50, { message: '用户名长度不能超过 50 位' })
  username?: string;

  @IsOptional()
  @IsString({ message: '头像地址必须为字符串' })
  @MaxLength(255, { message: '头像地址长度不能超过 255 位' })
  avatarUrl?: string | null;
}
