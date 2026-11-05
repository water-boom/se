import { IsEmail, IsNotEmpty, IsString, Length, MaxLength, MinLength } from 'class-validator';
import { RegisterDto } from '@syncnote/shared';

export class RegisterRequestDto implements RegisterDto {
  @IsEmail({}, { message: '邮箱格式不正确' })
  @IsNotEmpty({ message: '邮箱不能为空' })
  @Length(6, 100, { message: '邮箱长度必须在 6 到 100 字符之间' })
  email: string;

  @IsString({ message: '密码必须为字符串' })
  @MinLength(8, { message: '密码长度不能少于 8 位' })
  @MaxLength(32, { message: '密码长度不能超过 32 位' })
  password: string;

  @IsString({ message: '用户名必须为字符串' })
  @IsNotEmpty({ message: '用户名不能为空' })
  @Length(2, 50, { message: '用户名长度必须在 2 到 50 字符之间' })
  username: string;
}
