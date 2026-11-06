import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { ApiResponse } from '@syncnote/shared';

@Injectable()
export class TransformInterceptor<T> implements NestInterceptor<T, ApiResponse<T>> {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<ApiResponse<T>> {
    const res = context.switchToHttp()?.getResponse?.();
    return next.handle().pipe(
      map((data) => {
        if (res && res.headersSent) {
          return data;
        }
        if (Buffer.isBuffer(data) || (data && typeof data === 'object' && 'getStream' in data)) {
          return data;
        }
        // If response is already in standard ApiResponse envelope format
        if (
          data &&
          typeof data === 'object' &&
          'code' in data &&
          'message' in data &&
          'timestamp' in data &&
          'data' in data
        ) {
          return data as ApiResponse<T>;
        }

        return {
          code: 0,
          message: 'success',
          data: data ?? null,
          timestamp: Date.now(),
        };
      }),
    );
  }
}
