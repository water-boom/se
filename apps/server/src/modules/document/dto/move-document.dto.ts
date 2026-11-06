import { IsOptional, IsString } from 'class-validator';
import { MoveDocumentDto } from '@syncnote/shared';

export class MoveDocumentRequestDto implements MoveDocumentDto {
  @IsOptional()
  @IsString({ message: '目标父页面 ID 必须为字符串或 null' })
  targetParentId: string | null;

  @IsOptional()
  @IsString({ message: 'prevRank 必须为字符串' })
  prevRank?: string;

  @IsOptional()
  @IsString({ message: 'nextRank 必须为字符串' })
  nextRank?: string;
}
