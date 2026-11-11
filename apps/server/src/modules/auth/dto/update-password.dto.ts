import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { UpdatePasswordDto } from '@syncnote/shared';

export class UpdatePasswordRequestDto implements UpdatePasswordDto {
  @IsString({ message: '旧密码必须为字符串' })
  @IsNotEmpty({ message: '旧密码不能为空' })
  oldPassword: string;

  @IsString({ message: '新密码必须为字符串' })
  @MinLength(8, { message: '新密码长度不能少于 8 位' })
  @MaxLength(128, { message: '新密码长度不能超过 128 位' })
  newPassword: string;
}
