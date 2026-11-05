import { IsNotEmpty, IsString } from 'class-validator';
import { RefreshTokenDto } from '@syncnote/shared';

export class RefreshTokenRequestDto implements RefreshTokenDto {
  @IsString({ message: 'RefreshToken 必须为字符串' })
  @IsNotEmpty({ message: 'RefreshToken 不能为空' })
  refreshToken: string;
}
