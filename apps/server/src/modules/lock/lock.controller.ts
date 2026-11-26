import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { LockDocumentResponse } from '@syncnote/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { LockService } from './lock.service';
import { LockDocumentRequestDto } from './dto/lock-document.dto';

@Controller('api/v1/documents')
@UseGuards(JwtAuthGuard)
export class LockController {
  constructor(private readonly lockService: LockService) {}

  @Post(':docId/lock')
  async acquireLock(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
    @Body() dto?: LockDocumentRequestDto,
  ): Promise<LockDocumentResponse> {
    return this.lockService.acquireLock(docId, userId, dto?.reason);
  }

  @Post(':docId/unlock')
  async unlock(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean }> {
    const success = await this.lockService.unlock(docId, userId);
    return { success };
  }

  @Post(':docId/lock/force-unlock')
  async forceUnlock(
    @Param('docId') docId: string,
    @CurrentUser('id') userId: string,
  ): Promise<{ success: boolean }> {
    const success = await this.lockService.forceUnlock(docId, userId);
    return { success };
  }
}
