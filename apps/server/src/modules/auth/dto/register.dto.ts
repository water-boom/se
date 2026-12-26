import { IsEmail, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { RegisterDto } from '@syncnote/shared';

export class RegisterRequestDto implements RegisterDto {
  @IsEmail({}, { message: '邮箱格式不正确' })
  @IsNotEmpty({ message: '邮箱不能为空' })
  @MaxLength(100, { message: '邮箱不能超过 100 个字符' })
  email: string;

  @IsString({ message: '密码必须为字符串' })
  @MinLength(8, { message: '密码长度不能少于 8 位' })
  @MaxLength(128, { message: '密码长度不能超过 128 位' })
  password: string;

  @IsString({ message: '用户名必须为字符串' })
  @IsNotEmpty({ message: '用户名不能为空' })
  @MaxLength(50, { message: '用户名不能超过 50 个字符' })
  username: string;
}
