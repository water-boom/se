import { IsBoolean, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { CreateDocumentDto } from '@syncnote/shared';

export class CreateDocumentRequestDto implements CreateDocumentDto {
  @IsOptional()
  @IsBoolean()
  isRestricted?: boolean;

  @IsNotEmpty({ message: '工作空间 ID 不能为空' })
  @IsString({ message: '工作空间 ID 必须为字符串' })
  workspaceId: string;

  @IsOptional()
  @IsString({ message: '父页面 ID 必须为字符串' })
  parentId?: string | null;

  @IsOptional()
  @IsString({ message: '页面标题必须为字符串' })
  @MaxLength(200, { message: '页面标题不能超过 200 个字符' })
  title?: string;

  @IsOptional()
  @IsObject({ message: '初始 AST 必须为 JSON 对象' })
  initialAst?: Record<string, any>;

  @IsOptional()
  @IsString({ message: '文档图标必须为字符串' })
  @MaxLength(50, { message: '文档图标不能超过 50 个字符' })
  icon?: string | null;

  @IsOptional()
  @IsString({ message: '文档封面必须为字符串' })
  @MaxLength(512, { message: '文档封面不能超过 512 个字符' })
  cover?: string | null;
}
