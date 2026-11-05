import { IsEmail, IsEnum, IsNotEmpty, IsOptional } from 'class-validator';
import { Transform } from 'class-transformer';
import { AddMemberDto, UserRole } from '@syncnote/shared';

export class AddMemberRequestDto implements AddMemberDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsNotEmpty({ message: '邀请邮箱不能为空' })
  @IsEmail({}, { message: '邮箱格式不正确' })
  email: string;

  @IsOptional()
  @IsEnum(UserRole, { message: '角色必须为 OWNER, ADMIN, EDITOR 或 VIEWER' })
  role?: UserRole;
}
