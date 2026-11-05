import { IsEmail, IsNotEmpty, IsString, MinLength } from 'class-validator';
import { RegisterDto } from '@syncnote/shared';

export class RegisterRequestDto implements RegisterDto {
  @IsEmail({}, { message: '邮箱格式不正确' })
  @IsNotEmpty({ message: '邮箱不能为空' })
  email: string;

  @IsString({ message: '密码必须为字符串' })
  @MinLength(8, { message: '密码长度不能少于 8 位' })
  password: string;

  @IsString({ message: '用户名必须为字符串' })
  @IsNotEmpty({ message: '用户名不能为空' })
  username: string;
}
