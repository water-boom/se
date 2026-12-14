import {
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  CreateWorkspaceTemplateDto,
  UpdateWorkspaceTemplateDto,
} from '@syncnote/shared';

export class CreateWorkspaceTemplateRequestDto
  implements CreateWorkspaceTemplateDto
{
  @IsString({ message: '模板标题必须为字符串' })
  @IsNotEmpty({ message: '模板标题不能为空' })
  @MaxLength(120, { message: '模板标题不能超过 120 字符' })
  title: string;

  @IsOptional()
  @IsString({ message: '模板描述必须为字符串' })
  @MaxLength(255, { message: '模板描述不能超过 255 字符' })
  description?: string;

  @IsOptional()
  @IsString({ message: '模板分类必须为字符串' })
  @MaxLength(50, { message: '模板分类不能超过 50 字符' })
  category?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString({ message: '模板图标必须为字符串' })
  @MaxLength(50, { message: '模板图标不能超过 50 字符' })
  icon?: string | null;

  @IsOptional()
  @IsObject({ message: '模板内容 AST 必须为有效对象' })
  contentAst?: Record<string, any>;

  @IsOptional()
  @IsString({ message: '源文档 ID 必须为字符串' })
  sourceDocId?: string;
}

export class UpdateWorkspaceTemplateRequestDto
  implements UpdateWorkspaceTemplateDto
{
  @IsOptional()
  @IsString({ message: '模板标题必须为字符串' })
  @MaxLength(120, { message: '模板标题不能超过 120 字符' })
  title?: string;

  @IsOptional()
  @IsString({ message: '模板描述必须为字符串' })
  @MaxLength(255, { message: '模板描述不能超过 255 字符' })
  description?: string;

  @IsOptional()
  @IsString({ message: '模板分类必须为字符串' })
  @MaxLength(50, { message: '模板分类不能超过 50 字符' })
  category?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString({ message: '模板图标必须为字符串' })
  @MaxLength(50, { message: '模板图标不能超过 50 字符' })
  icon?: string | null;

  @IsOptional()
  @IsObject({ message: '模板内容 AST 必须为有效对象' })
  contentAst?: Record<string, any>;
}
