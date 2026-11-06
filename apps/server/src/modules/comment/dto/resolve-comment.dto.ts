import { IsBoolean, IsOptional } from 'class-validator';

export class ResolveCommentRequestDto {
  @IsOptional()
  @IsBoolean()
  isResolved?: boolean;
}
