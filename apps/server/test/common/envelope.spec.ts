import { Controller, Get, HttpStatus, INestApplication, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { Prisma } from '@prisma/client';
import { TransformInterceptor, GlobalExceptionFilter, BusinessException } from '../../src/common';

@Controller('test-envelope')
class TestEnvelopeController {
  @Get('success-raw')
  getSuccessRaw() {
    return { name: 'syncnote-test', active: true };
  }

  @Get('success-null')
  getSuccessNull() {
    return null;
  }

  @Get('not-found')
  getNotFound() {
    throw new NotFoundException('Target document was not found');
  }

  @Get('business-error')
  getBusinessError() {
    throw new BusinessException('Invalid document state', 40001, HttpStatus.BAD_REQUEST);
  }

  @Get('prisma-p2002')
  getPrismaConflict() {
    throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '5.22.0',
      meta: { target: ['slug'] },
    });
  }

  @Get('prisma-p2025')
  getPrismaNotFound() {
    throw new Prisma.PrismaClientKnownRequestError('Record to update not found', {
      code: 'P2025',
      clientVersion: '5.22.0',
    });
  }

  @Get('unexpected-error')
  getUnexpectedError() {
    throw new Error('Something went terribly wrong');
  }
}

describe('Global Response Envelope & Exception Filter', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [TestEnvelopeController],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('TransformInterceptor (Success envelopes)', () => {
    it('wraps raw object return value in { code: 0, message: "success", data, timestamp }', async () => {
      const res = await request(app.getHttpServer())
        .get('/test-envelope/success-raw')
        .expect(HttpStatus.OK);

      expect(res.body).toHaveProperty('code', 0);
      expect(res.body).toHaveProperty('message', 'success');
      expect(res.body.data).toEqual({ name: 'syncnote-test', active: true });
      expect(typeof res.body.timestamp).toBe('number');
    });

    it('wraps null return value safely with data: null', async () => {
      const res = await request(app.getHttpServer())
        .get('/test-envelope/success-null')
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data).toBeNull();
      expect(typeof res.body.timestamp).toBe('number');
    });
  });

  describe('GlobalExceptionFilter (Error envelopes)', () => {
    it('catches HttpException (404) and converts to standard envelope', async () => {
      const res = await request(app.getHttpServer())
        .get('/test-envelope/not-found')
        .expect(HttpStatus.NOT_FOUND);

      expect(res.body.code).toBe(404);
      expect(res.body.message).toBe('Target document was not found');
      expect(res.body.data).toBeNull();
      expect(typeof res.body.timestamp).toBe('number');
    });

    it('catches BusinessException with custom error code', async () => {
      const res = await request(app.getHttpServer())
        .get('/test-envelope/business-error')
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(40001);
      expect(res.body.message).toBe('Invalid document state');
      expect(res.body.data).toBeNull();
    });

    it('maps Prisma P2002 unique constraint violation to 409 Conflict', async () => {
      const res = await request(app.getHttpServer())
        .get('/test-envelope/prisma-p2002')
        .expect(HttpStatus.CONFLICT);

      expect(res.body.code).toBe(409);
      expect(res.body.message).toContain('唯一约束冲突');
      expect(res.body.data).toBeNull();
    });

    it('maps Prisma P2025 record not found to 404 NotFound', async () => {
      const res = await request(app.getHttpServer())
        .get('/test-envelope/prisma-p2025')
        .expect(HttpStatus.NOT_FOUND);

      expect(res.body.code).toBe(404);
      expect(res.body.message).toContain('请求的目标资源不存在');
      expect(res.body.data).toBeNull();
    });

    it('catches unknown generic Error and maps to 500 with envelope', async () => {
      const res = await request(app.getHttpServer())
        .get('/test-envelope/unexpected-error')
        .expect(HttpStatus.INTERNAL_SERVER_ERROR);

      expect(res.body.code).toBe(500);
      expect(res.body.message).toBe('Something went terribly wrong');
      expect(res.body.data).toBeNull();
    });
  });
});
