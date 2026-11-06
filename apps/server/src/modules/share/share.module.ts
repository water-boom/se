import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ShareController } from './share.controller';
import { ShareService } from './share.service';

@Module({
  imports: [JwtModule.register({})],
  controllers: [ShareController],
  providers: [ShareService],
  exports: [ShareService],
})
export class ShareModule {}
