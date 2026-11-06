import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { RedisModule } from '../../redis/redis.module';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { AttachmentController } from './attachment.controller';
import { AttachmentService } from './attachment.service';
import { MinioService } from './minio.service';

@Module({
  imports: [PrismaModule, RedisModule],
  controllers: [AttachmentController],
  providers: [AttachmentService, MinioService, DocumentPermissionGuard],
  exports: [AttachmentService, MinioService],
})
export class AttachmentModule {}
