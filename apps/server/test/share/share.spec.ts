import { Test, TestingModule } from '@nestjs/testing';
import {
  HttpException,
  HttpStatus,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { ShareService } from '../../src/modules/share/share.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { DocPermission, SharePermission, UserRole } from '@syncnote/shared';

describe('Task-20: Controlled External Link Sharing & Guest Auth (share.spec.ts)', () => {
  let shareService: ShareService;
  let permissionGuard: DocumentPermissionGuard;
  let mockPrisma: any;
  let mockRedis: any;
  let jwtService: JwtService;

  const docDb = new Map<string, any>();
  const shareDb = new Map<string, any>();
  const redisStore = new Map<string, { value: string; expireAt: number }>();

  beforeEach(async () => {
    docDb.clear();
    shareDb.clear();
    redisStore.clear();

    docDb.set('doc-100', {
      id: 'doc-100',
      workspaceId: 'ws-100',
      title: '产品对外公开白皮书',
      isDeleted: false,
      treePath: '/doc-100/',
    });

    mockRedis = {
      get: jest.fn(async (key: string) => {
        const item = redisStore.get(key);
        if (!item) return null;
        if (item.expireAt <= Date.now()) {
          redisStore.delete(key);
          return null;
        }
        return item.value;
      }),
      set: jest.fn(async (key: string, val: string, mode?: string, duration?: number) => {
        const ttl = mode === 'EX' ? (duration || 60) : 60;
        redisStore.set(key, { value: val, expireAt: Date.now() + ttl * 1000 });
        return 'OK';
      }),
      del: jest.fn(async (key: string) => {
        redisStore.delete(key);
        return 1;
      }),
    };

    mockPrisma = {
      document: {
        findUnique: jest.fn(async ({ where }: any) => {
          return docDb.get(where.id) || null;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          [...docDb.values()].filter((doc) => where.id.in.includes(doc.id) && doc.isRestricted),
        ),
      },
      documentShare: {
        create: jest.fn(async ({ data }: any) => {
          const id = `share-${Date.now()}`;
          const record = {
            id,
            ...data,
            createdAt: new Date(),
          };
          shareDb.set(data.shareToken, record);
          return record;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          const list: any[] = [];
          for (const s of shareDb.values()) {
            if (s.docId === where.docId) list.push(s);
          }
          return list;
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id) {
            for (const s of shareDb.values()) {
              if (s.id === where.id) return s;
            }
          }
          if (where.shareToken) {
            const s = shareDb.get(where.shareToken);
            if (!s) return null;
            return {
              ...s,
              document: docDb.get(s.docId),
            };
          }
          return null;
        }),
        delete: jest.fn(async ({ where }: any) => {
          for (const [k, v] of shareDb.entries()) {
            if (v.id === where.id) {
              shareDb.delete(k);
              return v;
            }
          }
          throw new NotFoundException();
        }),
      },
      workspaceMember: {
        findUnique: jest.fn(async ({ where }: any) => {
          const { workspaceId, userId } = where.workspaceId_userId;
          const roles: Record<string, UserRole> = {
            'user-owner': UserRole.OWNER,
            'user-admin': UserRole.ADMIN,
            'user-editor': UserRole.EDITOR,
            'user-viewer': UserRole.VIEWER,
          };
          return workspaceId === 'ws-100' && roles[userId] ? { role: roles[userId] } : null;
        }),
      },
      documentAcl: {
        findUnique: jest.fn(async () => null),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ShareService,
        DocumentPermissionGuard,
        JwtService,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => {
              if (key === 'JWT_ACCESS_SECRET') return 'test_jwt_access_secret_32_bytes_len';
              return null;
            },
          },
        },
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
      ],
    }).compile();

    shareService = module.get<ShareService>(ShareService);
    permissionGuard = module.get<DocumentPermissionGuard>(DocumentPermissionGuard);
    jwtService = module.get<JwtService>(JwtService);
  });

  describe('Share Link Creation & Password Salt Hashing', () => {
    it('creates share with high-entropy token, salted bcrypt password and expiry', async () => {
      const share = await shareService.createShare('doc-100', 'user-editor', {
        password: 'secure-pwd-123',
        permission: SharePermission.READ,
        allowExport: false,
        expiresInDays: 7,
      });

      expect(share.shareToken).toMatch(/^tk_[a-f0-9]{32}$/);
      expect(share.hasPassword).toBe(true);
      expect(share.allowExport).toBe(false);
      expect(share.expiresAt).toBeDefined();

      const stored = shareDb.get(share.shareToken);
      expect(stored.passwordHash).toBeDefined();
      expect(stored.passwordHash).not.toBe('secure-pwd-123');
      expect(await bcrypt.compare('secure-pwd-123', stored.passwordHash)).toBe(true);
    });

    it('rejects share creation while the document is freeze-locked', async () => {
      docDb.get('doc-100').isLocked = true;
      await expect(
        shareService.createShare('doc-100', 'user-editor', {
          permission: SharePermission.READ,
        }),
      ).rejects.toThrow(ForbiddenException);
      docDb.get('doc-100').isLocked = false;
    });

    it('queries share list and revokes a link successfully', async () => {
      const created = await shareService.createShare('doc-100', 'user-editor', {
        permission: SharePermission.READ,
      });

      const list = await shareService.getSharesByDoc('doc-100', 'user-editor');
      expect(list).toHaveLength(1);
      expect(list[0].id).toBe(created.id);

      const revoked = await shareService.revokeShare(created.id, 'user-editor');
      expect(revoked.success).toBe(true);

      const listAfter = await shareService.getSharesByDoc('doc-100', 'user-editor');
      expect(listAfter).toHaveLength(0);
    });
  });

  describe('Share management authorization', () => {
    it.each(['user-owner', 'user-admin', 'user-editor'])(
      'allows authorized member %s to create, list, and revoke shares',
      async (userId) => {
        const created = await shareService.createShare('doc-100', userId, {});
        expect(await shareService.getSharesByDoc('doc-100', userId)).toHaveLength(1);
        await expect(shareService.revokeShare(created.id, userId)).resolves.toEqual({ success: true });
      },
    );

    it.each([
      ['user-viewer', ForbiddenException],
      ['external-user', NotFoundException],
      ['guest_share-token', NotFoundException],
    ])('rejects share management by %s without modifying the share', async (userId, error) => {
      const created = await shareService.createShare('doc-100', 'user-editor', {});
      await expect(shareService.createShare('doc-100', userId, {})).rejects.toThrow(error);
      await expect(shareService.getSharesByDoc('doc-100', userId)).rejects.toThrow(error);
      await expect(shareService.revokeShare(created.id, userId)).rejects.toThrow(error);
      expect(shareDb.has(created.shareToken)).toBe(true);
    });

    it('enforces restricted-document ACLs even for workspace editors', async () => {
      const created = await shareService.createShare('doc-100', 'user-owner', {});
      docDb.get('doc-100').isRestricted = true;

      await expect(shareService.createShare('doc-100', 'user-editor', {})).rejects.toThrow(NotFoundException);
      await expect(shareService.getSharesByDoc('doc-100', 'user-editor')).rejects.toThrow(NotFoundException);
      await expect(shareService.revokeShare(created.id, 'user-editor')).rejects.toThrow(NotFoundException);

      mockPrisma.documentAcl.findUnique.mockResolvedValue({ permission: 'EDIT' });
      await expect(shareService.getSharesByDoc('doc-100', 'user-editor')).resolves.toHaveLength(1);
      await expect(shareService.revokeShare(created.id, 'user-editor')).resolves.toEqual({ success: true });
    });
  });

  describe('Guest Metadata & Password Verification with IP Rate Limiting', () => {
    it('returns public metadata without leaking passwordHash', async () => {
      const share = await shareService.createShare('doc-100', 'user-editor', {
        password: 'mypassword',
      });

      const meta = await shareService.getPublicShareMetadata(share.shareToken);
      expect(meta.title).toBe('产品对外公开白皮书');
      expect(meta.hasPassword).toBe(true);
      expect((meta as any).passwordHash).toBeUndefined();
    });

    it('rejects access to expired share link', async () => {
      const share = await shareService.createShare('doc-100', 'user-editor', {
        expiresInDays: 1,
      });

      // Manually simulate expiration in DB
      const record = shareDb.get(share.shareToken);
      record.expiresAt = new Date(Date.now() - 1000);

      await expect(
        shareService.getPublicShareMetadata(share.shareToken),
      ).rejects.toThrow(NotFoundException);
    });

    it('verifies correct password and issues ShareToken JWT', async () => {
      const share = await shareService.createShare('doc-100', 'user-editor', {
        password: 'correct-password',
      });

      const authRes = await shareService.verifySharePassword(
        share.shareToken,
        'correct-password',
        '192.168.1.100',
      );

      expect(authRes.shareAccessToken).toBeDefined();
      const decoded: any = jwtService.decode(authRes.shareAccessToken);
      expect(decoded.docId).toBe('doc-100');
      expect(decoded.tokenType).toBe('share');
    });

    it('enforces IP rate limiting: blocks IP for 15 minutes after 5 consecutive failed password attempts', async () => {
      const share = await shareService.createShare('doc-100', 'user-editor', {
        password: 'correct-password',
      });

      const ip = '10.0.0.1';

      // 4 wrong attempts should fail with UnauthorizedException (401)
      for (let i = 1; i <= 4; i++) {
        await expect(
          shareService.verifySharePassword(share.shareToken, 'wrong-pwd', ip),
        ).rejects.toThrow(UnauthorizedException);
      }

      // 5th wrong attempt fails with 401
      await expect(
        shareService.verifySharePassword(share.shareToken, 'wrong-pwd', ip),
      ).rejects.toThrow(UnauthorizedException);

      // 6th attempt is blocked by IP rate limit with 429 Too Many Requests, even if password is correct!
      try {
        await shareService.verifySharePassword(share.shareToken, 'correct-password', ip);
        fail('Should have been blocked with 429');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        expect(err.message).toContain('锁定 15 分钟');
      }
    });
  });

  describe('Integration: DocumentPermissionGuard with Share Credentials', () => {
    it('allows guest carrying share token to view document (READ)', async () => {
      const share = await shareService.createShare('doc-100', 'user-editor', {});
      const authRes = await shareService.verifySharePassword(share.shareToken, undefined);

      const decoded: any = jwtService.decode(authRes.shareAccessToken);

      const perm = await permissionGuard.resolveEffectivePermission('doc-100', undefined, decoded);
      expect(perm).toBe(DocPermission.READ);
    });

    it('allows logged-in user carrying share token to view document without !userId conflict', async () => {
      const share = await shareService.createShare('doc-100', 'user-editor', {});
      const authRes = await shareService.verifySharePassword(share.shareToken, undefined);

      const decoded: any = jwtService.decode(authRes.shareAccessToken);

      // User is logged in as external user, not a workspace member
      const perm = await permissionGuard.resolveEffectivePermission(
        'doc-100',
        { userId: 'authenticated-external-user' },
        decoded,
      );
      expect(perm).toBe(DocPermission.READ);
    });

    it('allows JwtStrategy to validate share token payload as a guest user', async () => {
      const { JwtStrategy } = await import('../../src/modules/auth/jwt.strategy');
      const share = await shareService.createShare('doc-100', 'user-editor', {});
      const authRes = await shareService.verifySharePassword(share.shareToken, undefined);
      const decoded: any = jwtService.decode(authRes.shareAccessToken);

      const strategy = new JwtStrategy(
        { get: () => 'test_jwt_access_secret_32_bytes_len' } as any,
        mockPrisma,
        mockRedis,
      );

      const user: any = await strategy.validate(decoded);
      expect(user.isShareGuest).toBe(true);
      expect(user.sharePayload.docId).toBe('doc-100');
      expect(user.sharePayload.permission).toBe(SharePermission.READ);
    });

    it('rejects a previously issued share token after revocation or expiration', async () => {
      const { JwtStrategy } = await import('../../src/modules/auth/jwt.strategy');
      const share = await shareService.createShare('doc-100', 'user-editor', {});
      const token = await shareService.verifySharePassword(share.shareToken);
      const decoded: any = jwtService.decode(token.shareAccessToken);
      const strategy = new JwtStrategy({ get: () => 'test_jwt_access_secret_32_bytes_len' } as any, mockPrisma, mockRedis);
      await expect(strategy.validate(decoded)).resolves.toMatchObject({ isShareGuest: true });
      shareDb.get(share.shareToken).expiresAt = new Date(Date.now() - 1000);
      await expect(strategy.validate(decoded)).rejects.toThrow(UnauthorizedException);
      shareDb.get(share.shareToken).expiresAt = null;
      await shareService.revokeShare(share.id, 'user-editor');
      await expect(strategy.validate(decoded)).rejects.toThrow(UnauthorizedException);
    });
  });
});
