import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ShareController } from './share.controller';
import { ShareService } from './share.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';

@Module({
  imports: [JwtModule.register({})],
  controllers: [ShareController],
  providers: [ShareService, DocumentPermissionGuard],
  exports: [ShareService],
})
export class ShareModule {}
