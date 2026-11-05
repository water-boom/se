import { Injectable } from '@nestjs/common';
import { ApiResponse } from '@syncnote/shared';

@Injectable()
export class AppService {
  getHealth(): ApiResponse<{ status: string }> {
    return {
      code: 0,
      message: 'success',
      data: { status: 'ok' },
      timestamp: Date.now(),
    };
  }
}
