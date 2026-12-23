import {
  Body,
  ForbiddenException,
  Optional,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  } from '@nestjs/common';
import { CommentDto } from '@syncnote/shared';
import { RateLimit } from '../../common/guards/rate-limit.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtStrategy } from '../auth/jwt.strategy';
import { CommentService } from './comment.service';
import { CreateCommentRequestDto } from './dto/create-comment.dto';
import { ResolveCommentRequestDto } from './dto/resolve-comment.dto';

@Controller('api/v1')
export class CommentController {
  constructor(
    private readonly commentService: CommentService,
    @Optional() private readonly strategy?: JwtStrategy,
  ) {}

  /**
   * POST /api/v1/documents/:docId/comments (API-44)
   * 发起全文评论或划词批注
   */
  @Post('documents/:docId/comments')
  @RateLimit({
    keyPrefix: 'comment_create',
    limit: 30,
    windowSeconds: 60,
    message: '评论提交过于频繁，请稍后再试',
  })
  async createComment(
    @Param('docId') docId: string,
    @CurrentUser() user: any,
    @Body() dto: CreateCommentRequestDto,
  ): Promise<CommentDto> {
    if (dto.shareAccessToken !== undefined) {
      if (!this.strategy || user.isShareGuest || !dto.shareAccessToken) {
        throw new ForbiddenException('请使用账号登录后评论');
      }
      const sharePayload = await this.strategy.verifyShareCredential(dto.shareAccessToken);
      return this.commentService.createComment(docId, { ...user, sharePayload }, dto);
    }
    return this.commentService.createComment(docId, user, dto);
  }

  /**
   * GET /api/v1/documents/:docId/comments (API-45)
   * 获取文档全量批注与楼中楼回复树
   */
  @Get('documents/:docId/comments')
  async getCommentsByDoc(
    @Param('docId') docId: string,
    @CurrentUser() user: any,
  ): Promise<CommentDto[]> {
    return this.commentService.getCommentsByDoc(docId, user);
  }

  /**
   * PATCH /api/v1/comments/:cId/resolve (API-46)
   * 切换批注已解决状态
   */
  @Patch('comments/:cId/resolve')
  async resolveComment(
    @Param('cId') cId: string,
    @CurrentUser() user: any,
    @Body() dto: ResolveCommentRequestDto,
  ): Promise<CommentDto> {
    return this.commentService.resolveComment(cId, user, dto);
  }

  /**
   * DELETE /api/v1/comments/:cId (API-47)
   * 删除评论
   */
  @Delete('comments/:cId')
  async deleteComment(
    @Param('cId') cId: string,
    @CurrentUser() user: any,
  ): Promise<{ success: boolean }> {
    return this.commentService.deleteComment(cId, user);
  }
}
