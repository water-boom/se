import { HttpStatus, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TransformInterceptor, GlobalExceptionFilter } from '../../src/common';
import { RedisService } from '../../src/redis/redis.service';

describe('Auth Module E2E (Registration, Login, Refresh, Me, Guard)', () => {
  let app: INestApplication;
  const mockUsers = new Map<string, any>();
  const revoked = new Map<string, string>();

  const mockPrismaService = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    user: {
      findUnique: jest.fn(async ({ where }: { where: { email?: string; id?: string } }) => {
        if (where.email) {
          for (const user of mockUsers.values()) {
            if (user.email.toLowerCase() === where.email.toLowerCase()) {
              return { ...user };
            }
          }
          return null;
        }
        if (where.id) {
          const user = mockUsers.get(where.id);
          return user ? { ...user } : null;
        }
        return null;
      }),
      create: jest.fn(async ({ data }: { data: any }) => {
        const newUser = {
          id: `mock-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          email: data.email,
          username: data.username,
          passwordHash: data.passwordHash,
          avatarUrl: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockUsers.set(newUser.id, newUser);
        return { ...newUser };
      }),
    },
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrismaService)
      .overrideProvider(RedisService)
      .useValue({ get: async (key: string) => revoked.get(key) || null,
        set: async (key: string, value: string) => { revoked.set(key, value); return 'OK'; } })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
      }),
    );
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  let registeredAccessToken = '';
  let registeredRefreshToken = '';
  let registeredUserId = '';

  describe('POST /api/v1/auth/register', () => {
    it('should reject invalid password shorter than 8 characters', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'alice@example.com',
          password: 'short',
          username: 'Alice',
        })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('密码长度不能少于 8 位');
    });

    it('should successfully register a user and store bcrypt salted hash', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'alice@example.com',
          password: 'Password123!',
          username: 'Alice',
        })
        .expect(HttpStatus.CREATED);

      expect(res.body.code).toBe(0);
      expect(res.body.data.user).toBeDefined();
      expect(res.body.data.user.email).toBe('alice@example.com');
      expect(res.body.data.user.username).toBe('Alice');
      expect(res.body.data.tokens.accessToken).toBeDefined();
      expect(res.body.data.tokens.refreshToken).toBeDefined();

      registeredAccessToken = res.body.data.tokens.accessToken;
      registeredRefreshToken = res.body.data.tokens.refreshToken;
      registeredUserId = res.body.data.user.id;

      // Verify password was securely hashed with bcrypt (never plain text)
      const storedUser = mockUsers.get(registeredUserId);
      expect(storedUser).toBeDefined();
      expect(storedUser.passwordHash).not.toBe('Password123!');
      expect(storedUser.passwordHash).toMatch(/^\$2[aby]\$/);
      expect(bcrypt.compareSync('Password123!', storedUser.passwordHash)).toBe(true);
    });

    it('should reject registering with an already existing email', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'alice@example.com',
          password: 'AnotherPassword123',
          username: 'AliceTwo',
        })
        .expect(HttpStatus.CONFLICT);

      expect(res.body.code).toBe(HttpStatus.CONFLICT);
      expect(res.body.message).toContain('该邮箱已被注册');
    });
  });

  describe('POST /api/v1/auth/login', () => {
    it('should reject incorrect password', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: 'alice@example.com',
          password: 'WrongPassword!',
        })
        .expect(HttpStatus.UNAUTHORIZED);

      expect(res.body.code).toBe(HttpStatus.UNAUTHORIZED);
      expect(res.body.message).toContain('邮箱或密码错误');
    });

    it('should reject non-existing user', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: 'Password123!',
        })
        .expect(HttpStatus.UNAUTHORIZED);

      expect(res.body.code).toBe(HttpStatus.UNAUTHORIZED);
      expect(res.body.message).toContain('邮箱或密码错误');
    });

    it('should login successfully with valid credentials and return dual tokens', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: 'alice@example.com',
          password: 'Password123!',
        })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.tokens.accessToken).toBeDefined();
      expect(res.body.data.tokens.refreshToken).toBeDefined();
      expect(res.body.data.tokens.expiresIn).toBe(7200);
      expect(res.body.data.user.email).toBe('alice@example.com');
    });
  });

  describe('POST /api/v1/auth/refresh', () => {
    it('should reject malformed or invalid refresh token', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: 'invalid.token.payload' })
        .expect(HttpStatus.UNAUTHORIZED);

      expect(res.body.code).toBe(HttpStatus.UNAUTHORIZED);
      expect(res.body.message).toContain('刷新令牌');
    });

    it('should successfully rotate tokens using valid refresh token', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: registeredRefreshToken })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.accessToken).toBeDefined();
      expect(res.body.data.refreshToken).toBeDefined();
      expect(res.body.data.expiresIn).toBe(7200);

      registeredAccessToken = res.body.data.accessToken;
      registeredRefreshToken = res.body.data.refreshToken;
    });
  });

  describe('GET /api/v1/auth/me (JwtAuthGuard & Session Recovery)', () => {
    it('should reject request without Bearer token', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .expect(HttpStatus.UNAUTHORIZED);

      expect(res.body.code).toBe(HttpStatus.UNAUTHORIZED);
    });

    it('should reject request with expired or corrupt token', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer invalid-token')
        .expect(HttpStatus.UNAUTHORIZED);

      expect(res.body.code).toBe(HttpStatus.UNAUTHORIZED);
    });

    it('should return user session profile when valid Bearer token is provided', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${registeredAccessToken}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.id).toBe(registeredUserId);
      expect(res.body.data.email).toBe('alice@example.com');
      expect(res.body.data.username).toBe('Alice');
    });
  });

  describe('POST /api/v1/auth/logout', () => {
    it('should return success response on logout', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${registeredAccessToken}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data).toEqual({ success: true });
      await request(app.getHttpServer()).get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${registeredAccessToken}`).expect(HttpStatus.UNAUTHORIZED);
      await request(app.getHttpServer()).post('/api/v1/auth/refresh')
        .send({ refreshToken: registeredRefreshToken }).expect(HttpStatus.UNAUTHORIZED);
    });
  });
});
