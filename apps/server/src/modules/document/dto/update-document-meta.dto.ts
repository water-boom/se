import { IsOptional, IsString } from 'class-validator';
import { UpdateDocumentMetaDto } from '@syncnote/shared';

export class UpdateDocumentMetaRequestDto implements UpdateDocumentMetaDto {
  @IsOptional()
  @IsString({ message: '文档图标必须为字符串' })
  icon?: string | null;

  @IsOptional()
  @IsString({ message: '文档封面必须为字符串' })
  cover?: string | null;
}
