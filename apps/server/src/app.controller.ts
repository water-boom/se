import { Controller, Get } from '@nestjs/common';
import { ApiResponse } from '@syncnote/shared';
import { AppService } from './app.service';
import { Public } from './modules/auth/public.decorator';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  @Public()
  async getHealth(): Promise<
    ApiResponse<{ status: string; checks?: { database: string; redis: string } }>
  > {
    return this.appService.getHealth();
  }
}
