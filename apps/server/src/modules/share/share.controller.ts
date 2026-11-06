import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import {
  CreateShareDto,
  PublicShareMetadata,
  ShareAuthResponse,
  ShareItemDto,
  VerifySharePasswordDto,
} from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Public } from '../auth/public.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { ShareService } from './share.service';

@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class ShareController {
  constructor(private readonly shareService: ShareService) {}

  @Post('documents/:docId/shares')
  async createShare(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateShareDto,
  ): Promise<ShareItemDto> {
    return this.shareService.createShare(docId, userId, dto);
  }

  @Get('documents/:docId/shares')
  async getSharesByDoc(
    @Param('docId') docId: string,
  ): Promise<ShareItemDto[]> {
    return this.shareService.getSharesByDoc(docId);
  }

  @Delete('shares/:shareId')
  async revokeShare(
    @Param('shareId') shareId: string,
  ): Promise<{ success: boolean }> {
    return this.shareService.revokeShare(shareId);
  }

  @Public()
  @Get('shares/:token')
  async getPublicShareMetadata(
    @Param('token') token: string,
  ): Promise<PublicShareMetadata> {
    return this.shareService.getPublicShareMetadata(token);
  }

  @Public()
  @Post('shares/:token/verify')
  async verifySharePassword(
    @Param('token') token: string,
    @Body() dto: VerifySharePasswordDto,
    @Req() req: Request,
  ): Promise<ShareAuthResponse> {
    const rawIp =
      (req.headers['x-forwarded-for'] as string) ||
      req.ip ||
      req.socket.remoteAddress ||
      '127.0.0.1';
    const ip = rawIp.split(',')[0].trim();
    return this.shareService.verifySharePassword(token, dto.password, ip);
  }
}
