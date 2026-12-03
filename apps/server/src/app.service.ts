import { Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ApiResponse } from '@syncnote/shared';
import { PrismaService } from './prisma/prisma.service';
import { RedisService } from './redis/redis.service';

@Injectable()
export class AppService {
  constructor(
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async getHealth(): Promise<
    ApiResponse<{
      status: string;
      checks?: { database: string; redis: string };
    }>
  > {
    let database = 'skipped';
    let redis = 'skipped';

    if (typeof (this.prisma as any)?.$queryRaw === 'function') {
      try {
        await (this.prisma as any).$queryRaw`SELECT 1`;
        database = 'ok';
      } catch {
        database = 'down';
      }
    }

    if (this.redis) {
      redis =
        typeof this.redis.isReady === 'function' && this.redis.isReady()
          ? 'ok'
          : typeof this.redis.isOptionalUnitTestBypass === 'function' &&
              this.redis.isOptionalUnitTestBypass()
            ? 'skipped'
            : 'down';
    }

    if (database === 'down') {
      throw new ServiceUnavailableException('Database connectivity degraded');
    }

    const overallStatus =
      redis === 'down' && process.env.NODE_ENV === 'production'
        ? 'degraded'
        : 'ok';

    return {
      code: 0,
      message: overallStatus === 'ok' ? 'success' : 'degraded',
      data: {
        status: overallStatus,
        ...(database !== 'skipped' || redis !== 'skipped'
          ? { checks: { database, redis } }
          : {}),
      },
      timestamp: Date.now(),
    };
  }
}
