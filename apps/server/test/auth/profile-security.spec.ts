import { HttpStatus, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TransformInterceptor, GlobalExceptionFilter } from '../../src/common';

describe('Profile & Security Management (PATCH /profile & POST /password)', () => {
  let app: INestApplication;
  const mockUsers = new Map<string, any>();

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
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: any }) => {
        const existing = mockUsers.get(where.id);
        if (!existing) {
          throw new Error('User not found');
        }
        const updated = {
          ...existing,
          ...data,
          updatedAt: new Date(),
        };
        mockUsers.set(where.id, updated);
        return { ...updated };
      }),
    },
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrismaService)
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

  let testUserToken = '';
  let testUserId = '';
  const initialPassword = 'Password123!';

  beforeAll(async () => {
    // Register a test user
    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'bob@syncnote.test',
        password: initialPassword,
        username: 'BobInitial',
      })
      .expect(HttpStatus.CREATED);

    testUserToken = regRes.body.data.tokens.accessToken;
    testUserId = regRes.body.data.user.id;
  });

  // ---------------------------------------------------------------------------
  // PATCH /api/v1/auth/profile
  // ---------------------------------------------------------------------------
  describe('PATCH /api/v1/auth/profile', () => {
    it('should reject unauthenticated request with 401', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/auth/profile')
        .send({ username: 'Hacker' })
        .expect(HttpStatus.UNAUTHORIZED);

      expect(res.body.code).toBe(HttpStatus.UNAUTHORIZED);
    });

    it('should reject empty or whitespace username with 400', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({ username: '   ' })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('用户名不能为空');
    });

    it('should reject username exceeding 50 characters with 400', async () => {
      const longName = 'A'.repeat(51);
      const res = await request(app.getHttpServer())
        .patch('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({ username: longName })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(HttpStatus.BAD_REQUEST);
    });

    it('should successfully update username and return updated UserProfile', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({ username: 'BobUpdated' })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.id).toBe(testUserId);
      expect(res.body.data.username).toBe('BobUpdated');
      expect(res.body.data.email).toBe('bob@syncnote.test');

      // Verify persistence in mock DB
      const userInDb = mockUsers.get(testUserId);
      expect(userInDb.username).toBe('BobUpdated');
    });

    it('should successfully update avatarUrl and preserve existing username', async () => {
      const avatarUrl = 'https://api.dicebear.com/7.x/avataaars/svg?seed=bob';
      const res = await request(app.getHttpServer())
        .patch('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({ avatarUrl })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.avatarUrl).toBe(avatarUrl);
      expect(res.body.data.username).toBe('BobUpdated');

      const userInDb = mockUsers.get(testUserId);
      expect(userInDb.avatarUrl).toBe(avatarUrl);
    });

    it('should successfully update both username and avatarUrl together', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({
          username: 'BobPro',
          avatarUrl: 'https://example.com/custom-avatar.png',
        })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.username).toBe('BobPro');
      expect(res.body.data.avatarUrl).toBe('https://example.com/custom-avatar.png');
    });

    it('should successfully clear avatarUrl when null is provided', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({ avatarUrl: null })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.avatarUrl).toBeNull();
      expect(mockUsers.get(testUserId).avatarUrl).toBeNull();
    });

    it('should normalize whitespace avatarUrl to null instead of empty string', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({ avatarUrl: '   ' })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.avatarUrl).toBeNull();
      expect(mockUsers.get(testUserId).avatarUrl).toBeNull();
    });

    it('should reject share guest credentials with 403 Forbidden', async () => {
      const jwtService = app.get(JwtService);
      const guestToken = await jwtService.signAsync(
        {
          tokenType: 'share',
          shareToken: 'share-guest-profile',
          docId: 'mock-doc',
          permission: 'READ',
        },
        { secret: process.env.JWT_ACCESS_SECRET || 'syncnote_access_super_secret_key_2026_at_least_32_bytes' },
      );

      const res = await request(app.getHttpServer())
        .patch('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${guestToken}`)
        .send({ username: 'Attacker' })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('外链访客');
    });
  });

  // ---------------------------------------------------------------------------
  // POST /api/v1/auth/password
  // ---------------------------------------------------------------------------
  describe('POST /api/v1/auth/password', () => {
    it('should reject unauthenticated request with 401', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/password')
        .send({
          oldPassword: initialPassword,
          newPassword: 'BrandNewPassword123!',
        })
        .expect(HttpStatus.UNAUTHORIZED);

      expect(res.body.code).toBe(HttpStatus.UNAUTHORIZED);
    });

    it('should reject when new password is shorter than 8 characters', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/password')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({
          oldPassword: initialPassword,
          newPassword: 'short',
        })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('新密码长度不能少于 8 位');
    });

    it('should reject when old password is incorrect', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/password')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({
          oldPassword: 'WrongOldPassword123!',
          newPassword: 'BrandNewPassword123!',
        })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('旧密码不正确');
    });

    it('should reject when old password is empty string', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/password')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({
          oldPassword: '',
          newPassword: 'BrandNewPassword123!',
        })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('旧密码不能为空');
    });

    it('should reject when new password exceeds 128 characters', async () => {
      const longPassword = 'P'.repeat(129);
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/password')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({
          oldPassword: initialPassword,
          newPassword: longPassword,
        })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('新密码长度不能超过 128 位');
    });

    it('should reject share guest credentials on password change with 403 Forbidden', async () => {
      const jwtService = app.get(JwtService);
      const guestToken = await jwtService.signAsync(
        {
          tokenType: 'share',
          shareToken: 'share-guest-pass',
          docId: 'mock-doc',
          permission: 'READ',
        },
        { secret: process.env.JWT_ACCESS_SECRET || 'syncnote_access_super_secret_key_2026_at_least_32_bytes' },
      );

      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/password')
        .set('Authorization', `Bearer ${guestToken}`)
        .send({
          oldPassword: 'any',
          newPassword: 'BrandNewPassword123!',
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('外链访客');
    });

    it('should reject when new password is identical to old password', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/password')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({
          oldPassword: initialPassword,
          newPassword: initialPassword,
        })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('新密码不能与旧密码相同');
    });

    it('should successfully update password with valid old and new password', async () => {
      const newPassword = 'NewSecretPassword2026!';
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/password')
        .set('Authorization', `Bearer ${testUserToken}`)
        .send({
          oldPassword: initialPassword,
          newPassword,
        })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.success).toBe(true);
      expect(res.body.data.message).toContain('密码修改成功');

      // Verify database stored bcrypt hash, not plain text
      const storedUser = mockUsers.get(testUserId);
      expect(storedUser.passwordHash).not.toBe(newPassword);
      expect(storedUser.passwordHash).toMatch(/^\$2[aby]\$/);
      expect(bcrypt.compareSync(newPassword, storedUser.passwordHash)).toBe(true);

      // Verify old password cannot be used to log in anymore
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: 'bob@syncnote.test',
          password: initialPassword,
        })
        .expect(HttpStatus.UNAUTHORIZED);

      // Verify new password can be used to log in successfully
      const loginRes = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: 'bob@syncnote.test',
          password: newPassword,
        })
        .expect(HttpStatus.OK);

      expect(loginRes.body.code).toBe(0);
      expect(loginRes.body.data.tokens.accessToken).toBeDefined();
    });
  });
});
