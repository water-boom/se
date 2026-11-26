import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { TreeModule } from '../tree/tree.module';
import { DocumentModule } from '../document/document.module';
import { TrashController } from './trash.controller';
import { TrashService } from './trash.service';

import { SearchModule } from '../search/search.module';
import { AttachmentModule } from '../attachment/attachment.module';

@Module({
  imports: [PrismaModule, TreeModule, DocumentModule, SearchModule, AttachmentModule],
  controllers: [TrashController],
  providers: [TrashService],
  exports: [TrashService],
})
export class TrashModule {}
