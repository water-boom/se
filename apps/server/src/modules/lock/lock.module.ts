import { Module } from '@nestjs/common';
import { LockController } from './lock.controller';
import { LockService } from './lock.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';

@Module({
  controllers: [LockController],
  providers: [LockService, DocumentPermissionGuard],
  exports: [LockService],
})
export class LockModule {}
