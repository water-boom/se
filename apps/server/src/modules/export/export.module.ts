import { Module } from '@nestjs/common';
import { ExportController } from './export.controller';
import { ExportService } from './export.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';

@Module({
  controllers: [ExportController],
  providers: [ExportService, DocumentPermissionGuard],
  exports: [ExportService],
})
export class ExportModule {}
