import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { UpdateWorkspaceDto } from '@syncnote/shared';

export const HARD_MAX_WORKSPACE_QUOTA_BYTES = 100 * 1024 * 1024 * 1024; // 100GB

export class UpdateWorkspaceRequestDto implements UpdateWorkspaceDto {
  @IsOptional()
  @IsString({ message: '工作空间名称必须为字符串' })
  @MaxLength(100, { message: '工作空间名称不能超过 100 字符' })
  name?: string;

  @IsOptional()
  @IsString({ message: '图标标识必须为字符串' })
  @MaxLength(50, { message: '图标标识不能超过 50 字符' })
  icon?: string;

  @IsOptional()
  @IsInt({ message: '存储配额必须为整数字节值' })
  @Min(1024 * 1024, { message: '存储配额至少为 1MB' })
  @Max(HARD_MAX_WORKSPACE_QUOTA_BYTES, { message: '存储配额不能超过系统硬上限 (100GB)' })
  storageQuotaBytes?: number;
}
