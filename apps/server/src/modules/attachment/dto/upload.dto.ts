import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ConfirmUploadDto, PresignUploadDto } from '@syncnote/shared';

const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024;

export class PresignUploadRequestDto implements PresignUploadDto {
  @IsString({ message: '文件名必须为字符串' })
  @IsNotEmpty({ message: '文件名不能为空' })
  @MaxLength(255, { message: '文件名不能超过 255 字符' })
  filename: string;

  @IsInt({ message: '文件大小必须为整数字节值' })
  @Min(1, { message: '禁止上传空文件' })
  @Max(MAX_FILE_SIZE_BYTES, { message: '单文件大小不能超过 100MB' })
  fileSize: number;

  @IsString({ message: 'MIME 类型必须为字符串' })
  @IsNotEmpty({ message: 'MIME 类型不能为空' })
  @MaxLength(100, { message: 'MIME 类型不能超过 100 字符' })
  mimeType: string;

  @IsString({ message: 'SHA-256 哈希必须为字符串' })
  @Matches(/^[a-fA-F0-9]{64}$/, { message: 'fileSha256 必须为 64 位十六进制哈希' })
  fileSha256: string;

  @IsOptional()
  @IsString()
  docId?: string;

  @IsOptional()
  @IsString()
  workspaceId?: string;
}

export class ConfirmUploadRequestDto implements ConfirmUploadDto {
  @IsString({ message: 'attachmentId 必须为字符串' })
  @IsNotEmpty({ message: '缺少 attachmentId' })
  attachmentId: string;
}
