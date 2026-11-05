import { IsEmail, IsNotEmpty, IsString } from 'class-validator';
import { LoginDto } from '@syncnote/shared';

export class LoginRequestDto implements LoginDto {
  @IsEmail({}, { message: '邮箱格式不正确' })
  @IsNotEmpty({ message: '邮箱不能为空' })
  email: string;

  @IsString({ message: '密码必须为字符串' })
  @IsNotEmpty({ message: '密码不能为空' })
  password: string;
}
