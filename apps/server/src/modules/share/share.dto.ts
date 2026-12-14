import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { CreateShareDto, SharePermission, VerifySharePasswordDto } from '@syncnote/shared';

export class CreateShareRequestDto implements CreateShareDto {
  @IsOptional() @IsString() @MaxLength(128)
  password?: string;

  @IsOptional() @IsEnum(SharePermission)
  permission?: SharePermission;

  @IsOptional() @IsBoolean()
  allowExport?: boolean;

  @IsOptional() @IsBoolean()
  disableCopy?: boolean;

  @IsOptional() @IsBoolean()
  includeChildren?: boolean;

  @IsOptional() @IsInt() @Min(0) @Max(3650)
  expiresInDays?: number | null;
}

export class VerifySharePasswordRequestDto implements VerifySharePasswordDto {
  @IsOptional() @IsString() @MaxLength(128)
  password?: string;
}
