import { IsEnum, IsNotEmpty } from 'class-validator';
import { UpdateMemberRoleDto, UserRole } from '@syncnote/shared';

export class UpdateMemberRoleRequestDto implements UpdateMemberRoleDto {
  @IsNotEmpty({ message: '角色不能为空' })
  @IsEnum(UserRole, { message: '角色必须为 OWNER, ADMIN, EDITOR 或 VIEWER' })
  role: UserRole;
}
