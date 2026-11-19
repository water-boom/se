import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { WorkspaceModule } from './modules/workspace/workspace.module';
import { DocumentModule } from './modules/document/document.module';
import { TrashModule } from './modules/trash/trash.module';
import { TagModule } from './modules/tag/tag.module';
import { FavoriteModule } from './modules/favorite/favorite.module';
import { RedisModule } from './redis/redis.module';
import { LockModule } from './modules/lock/lock.module';
import { VersionModule } from './modules/version/version.module';
import { ShareModule } from './modules/share/share.module';
import { AttachmentModule } from './modules/attachment/attachment.module';
import { SearchModule } from './modules/search/search.module';
import { CommentModule } from './modules/comment/comment.module';
import { ExportModule } from './modules/export/export.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuditInterceptor } from './modules/audit/audit.interceptor';
import { TransformInterceptor, GlobalExceptionFilter } from './common';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    PrismaModule,
    RedisModule,
    AuthModule,
    WorkspaceModule,
    DocumentModule,
    TrashModule,
    TagModule,
    FavoriteModule,
    LockModule,
    VersionModule,
    ShareModule,
    AttachmentModule,
    SearchModule,
    CommentModule,
    ExportModule,
    AuditModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule {}
