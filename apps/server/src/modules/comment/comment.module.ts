import { Module } from '@nestjs/common';
import { CommentController } from './comment.controller';
import { CommentService } from './comment.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';

@Module({
  controllers: [CommentController],
  providers: [CommentService, DocumentPermissionGuard],
  exports: [CommentService],
})
export class CommentModule {}
