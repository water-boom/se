import { Module } from '@nestjs/common';
import { LexoRankService } from './lexorank.service';

@Module({
  providers: [LexoRankService],
  exports: [LexoRankService],
})
export class TreeModule {}
