import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AttachmentModule } from '../attachment/attachment.module';
import { SearchModule } from '../search/search.module';
import { StarterService } from './starter.service';

@Module({
  imports: [PrismaModule, AttachmentModule, SearchModule],
  providers: [StarterService],
  exports: [StarterService],
})
export class StarterModule {}
