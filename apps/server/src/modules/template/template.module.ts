import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { TemplateController } from './template.controller';
import { TemplateService } from './template.service';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [TemplateController],
  providers: [TemplateService, DocumentPermissionGuard],
  exports: [TemplateService],
})
export class TemplateModule {}
