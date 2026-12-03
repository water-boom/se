import { Test, TestingModule } from '@nestjs/testing';
import { ServiceUnavailableException } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaService } from './prisma/prisma.service';
import { RedisService } from './redis/redis.service';

describe('AppController', () => {
  it('returns healthy status without dependencies in lightweight module', async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    const appController = app.get<AppController>(AppController);
    const response = await appController.getHealth();
    expect(response.code).toBe(0);
    expect(response.data).toEqual({ status: 'ok' });
  });

  it('probes database and redis readiness when available', async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        {
          provide: PrismaService,
          useValue: { $queryRaw: jest.fn(async () => [{ '?column?': 1 }]) },
        },
        {
          provide: RedisService,
          useValue: { isReady: () => true, isOptionalUnitTestBypass: () => false },
        },
      ],
    }).compile();

    const appController = app.get<AppController>(AppController);
    const response = await appController.getHealth();
    expect(response.data).toEqual({
      status: 'ok',
      checks: { database: 'ok', redis: 'ok' },
    });
  });

  it('throws 503 when database check fails', async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        {
          provide: PrismaService,
          useValue: { $queryRaw: jest.fn(async () => { throw new Error('db down'); }) },
        },
      ],
    }).compile();

    const appController = app.get<AppController>(AppController);
    await expect(appController.getHealth()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
