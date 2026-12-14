import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  } from '@nestjs/common';
import { Request } from 'express';
import {
  PublicShareMetadata,
  PublicShareTreeNodeDto,
  ShareAuthResponse,
  ShareItemDto,
} from '@syncnote/shared';
import { RateLimit } from '../../common/guards/rate-limit.guard';
import { Public } from '../auth/public.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { ShareService } from './share.service';
import { CreateShareRequestDto, VerifySharePasswordRequestDto } from './share.dto';

@Controller('api/v1')
export class ShareController {
  constructor(private readonly shareService: ShareService) {}

  @Post('documents/:docId/shares')
  async createShare(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateShareRequestDto,
  ): Promise<ShareItemDto> {
    return this.shareService.createShare(docId, userId, dto);
  }

  @Get('documents/:docId/shares')
  async getSharesByDoc(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
  ): Promise<ShareItemDto[]> {
    return this.shareService.getSharesByDoc(docId, userId);
  }

  @Delete('shares/:shareId')
  async revokeShare(
    @Param('shareId') shareId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean }> {
    return this.shareService.revokeShare(shareId, userId);
  }

  @Get('shares/:token/tree')
  async getShareTree(
    @Param('token') token: string,
    @Req() req: Request & { user?: any; sharePayload?: any },
  ): Promise<PublicShareTreeNodeDto[]> {
    const sharePayload = req?.user?.sharePayload || req?.sharePayload;
    return this.shareService.getShareTree(token, sharePayload);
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
  @RateLimit({
    keyPrefix: 'share_verify',
    limit: 30,
    windowSeconds: 60,
    message: '外链验证过于频繁，请稍后再试',
  })
  async verifySharePassword(
    @Param('token') token: string,
    @Body() dto: VerifySharePasswordRequestDto,
    @Req() req: Request,
  ): Promise<ShareAuthResponse> {
    // Rely on Express trust-proxy setting rather than raw user-controlled X-Forwarded-For headers.
    const ip = String(req.ip || req.socket?.remoteAddress || '127.0.0.1').trim();
    return this.shareService.verifySharePassword(token, dto.password, ip);
  }
}
