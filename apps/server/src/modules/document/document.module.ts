import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { TreeModule } from '../tree/tree.module';
import { DocumentController } from './document.controller';
import { DocumentService } from './document.service';
import { DocumentPermissionGuard } from './document-permission.guard';

import { SearchModule } from '../search/search.module';

@Module({
  imports: [PrismaModule, TreeModule, SearchModule],
  controllers: [DocumentController],
  providers: [DocumentService, DocumentPermissionGuard],
  exports: [DocumentService, DocumentPermissionGuard],
})
export class DocumentModule {}
