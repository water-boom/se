import { ArrayUnique, IsArray, IsBoolean, IsEnum, IsNotEmpty, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export enum AclWhitelistPermission {
  READ = 'READ',
  EDIT = 'EDIT',
}

export class AclWhitelistEntryDto {
  @IsString({ message: '白名单用户 ID 必须为字符串' })
  @IsNotEmpty({ message: '白名单用户 ID 不能为空' })
  userId: string;

  @IsEnum(AclWhitelistPermission, { message: '权限必须为 READ 或 EDIT' })
  permission: 'READ' | 'EDIT';
}

export class SetAclsRequestDto {
  @IsBoolean({ message: 'isRestricted 必须为布尔值' })
  isRestricted: boolean;

  @IsOptional()
  @IsArray({ message: 'whitelist 必须为数组' })
  @ValidateNested({ each: true })
  @Type(() => AclWhitelistEntryDto)
  @ArrayUnique((entry: AclWhitelistEntryDto) => entry?.userId, {
    message: '白名单中存在重复的用户 ID',
  })
  whitelist?: AclWhitelistEntryDto[];
}
