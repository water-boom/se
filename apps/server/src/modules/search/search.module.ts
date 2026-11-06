import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { RedisModule } from '../../redis/redis.module';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { MeiliSearchService } from './meilisearch.service';
import { SearchService } from './search.service';
import { SearchController } from './search.controller';

@Module({
  imports: [PrismaModule, RedisModule],
  controllers: [SearchController],
  providers: [SearchService, MeiliSearchService, DocumentPermissionGuard],
  exports: [SearchService, MeiliSearchService],
})
export class SearchModule {}
