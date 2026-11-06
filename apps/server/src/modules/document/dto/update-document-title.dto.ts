import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { UpdateDocumentTitleDto } from '@syncnote/shared';

export class UpdateDocumentTitleRequestDto implements UpdateDocumentTitleDto {
  @IsNotEmpty({ message: '文档标题不能为空' })
  @IsString({ message: '文档标题必须为字符串' })
  @MaxLength(200, { message: '文档标题不能超过 200 个字符' })
  title: string;
}
