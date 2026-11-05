import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { ApiResponse } from '@syncnote/shared';
import { BusinessException } from '../exceptions/business.exception';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal Server Error';

    if (exception instanceof BusinessException) {
      status = exception.getStatus();
      code = exception.code;
      message = exception.message;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = status;
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        const resObj = res as Record<string, any>;
        if (resObj.message) {
          message = Array.isArray(resObj.message)
            ? resObj.message.join('; ')
            : String(resObj.message);
        } else {
          message = exception.message;
        }
        if (typeof resObj.code === 'number') {
          code = resObj.code;
        }
      } else {
        message = exception.message;
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2000': {
          status = HttpStatus.BAD_REQUEST;
          code = HttpStatus.BAD_REQUEST;
          message = '输入内容超出字段允许的最大长度限制 (Value too long for column)';
          break;
        }
        case 'P2002': {
          status = HttpStatus.CONFLICT;
          code = HttpStatus.CONFLICT;
          const target = (exception.meta?.target as string[])?.join?.(', ') || '';
          message = target
            ? `资源冲突或已存在: ${target} 唯一约束冲突`
            : '唯一约束冲突，目标资源已存在 (Unique constraint violation)';
          break;
        }
        case 'P2025': {
          status = HttpStatus.NOT_FOUND;
          code = HttpStatus.NOT_FOUND;
          message = '请求的目标资源不存在 (Record not found)';
          break;
        }
        case 'P2003': {
          status = HttpStatus.BAD_REQUEST;
          code = HttpStatus.BAD_REQUEST;
          message = '外键关联数据不存在或无效约束 (Foreign key constraint violation)';
          break;
        }
        default: {
          status = HttpStatus.BAD_REQUEST;
          code = HttpStatus.BAD_REQUEST;
          message = `数据库请求异常: [${exception.code}] ${exception.message}`;
          break;
        }
      }
    } else if (exception instanceof Error) {
      const isProduction = process.env.NODE_ENV === 'production';
      message = isProduction ? 'Internal Server Error' : (exception.message || 'Internal Server Error');
      this.logger.error(`Unhandled exception: ${exception.message}`, exception.stack);
    } else {
      this.logger.error('Unknown exception caught', exception);
    }

    const envelope: ApiResponse<null> = {
      code,
      message,
      data: null,
      timestamp: Date.now(),
    };

    response.status(status).json(envelope);
  }
}
