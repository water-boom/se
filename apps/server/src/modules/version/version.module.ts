import { Module } from '@nestjs/common';
import { VersionController } from './version.controller';
import { VersionService } from './version.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';

@Module({
  controllers: [VersionController],
  providers: [VersionService, DocumentPermissionGuard],
  exports: [VersionService],
})
export class VersionModule {}
