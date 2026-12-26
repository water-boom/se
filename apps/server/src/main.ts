import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';

const bootstrapLogger = new Logger('Bootstrap');

function parseTrustProxy(raw: string | undefined): boolean | number | string {
  const val = raw?.trim();
  if (!val || val === 'false' || val === '0') return false;
  if (val === 'true') return true;
  const num = Number(val);
  return Number.isInteger(num) && num >= 0 ? num : val;
}

function parseCorsOrigins(
  raw: string | undefined,
  isProduction: boolean,
): boolean | string[] {
  const val = raw?.trim();
  if (!val) {
    if (isProduction) {
      bootstrapLogger.warn(
        'CORS_ORIGINS 未配置：生产环境已关闭跨域访问，请显式配置允许的前端源。',
      );
      return false;
    }
    return true;
  }
  if (val === '*') {
    if (isProduction) {
      bootstrapLogger.warn(
        'CORS_ORIGINS=* 在携带凭据的生产环境中不安全，已忽略；请配置明确来源。',
      );
      return false;
    }
    return true;
  }
  return val
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function applyBaselineSecurityHeaders(_req: Request, res: Response, next: NextFunction): void {
  if (!res.getHeader('X-Content-Type-Options')) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
  if (!res.getHeader('X-Frame-Options')) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }
  if (!res.getHeader('Referrer-Policy')) {
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  next();
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });
  app.enableShutdownHooks();
  const isAttachmentContentPut = (req: any) =>
    req?.method === 'PUT' && /^\/api\/v1\/attachments\/[^/]+\/content$/i.test(req?.path || '');
  app.useBodyParser('json', {
    limit: '10mb',
    type: (req: any) => {
      if (isAttachmentContentPut(req)) return false;
      const ct = String(req?.headers?.['content-type'] || '').toLowerCase();
      return ct === 'application/json' || ct.includes('/json') || ct.includes('+json');
    },
  });
  app.useBodyParser('urlencoded', {
    extended: true,
    limit: '10mb',
    type: (req: any) => {
      if (isAttachmentContentPut(req)) return false;
      const ct = String(req?.headers?.['content-type'] || '').toLowerCase();
      return ct.startsWith('application/x-www-form-urlencoded');
    },
  });
  const instance = app.getHttpAdapter()?.getInstance?.();
  if (typeof instance?.set === 'function') {
    instance.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));
  }
  if (typeof instance?.disable === 'function') {
    instance.disable('x-powered-by');
  }
  if (typeof instance?.use === 'function') {
    instance.use(applyBaselineSecurityHeaders);
  }
  app.enableCors({
    origin: parseCorsOrigins(
      process.env.CORS_ORIGINS,
      process.env.NODE_ENV === 'production',
    ),
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );
  // TransformInterceptor & GlobalExceptionFilter are registered once via AppModule APP_INTERCEPTOR / APP_FILTER.
  const port = process.env.SERVER_PORT || 3000;
  await app.listen(port);
  bootstrapLogger.log(`Noter Server running on http://localhost:${port}`);
}
bootstrap();
