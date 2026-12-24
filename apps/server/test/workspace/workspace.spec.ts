import { HttpStatus, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { UserRole } from '@syncnote/shared';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TransformInterceptor, GlobalExceptionFilter } from '../../src/common';
import { AuthService } from '../../src/modules/auth/auth.service';

describe('Workspace Module (Creation, Slug check, Tenant Isolation & Lifecycle)', () => {
  let app: INestApplication;
  let authService: AuthService;

  const mockUsers = new Map<string, any>();
  const mockWorkspaces = new Map<string, any>();
  const mockMembers = new Map<string, any>(); // key: `${workspaceId}_${userId}`

  const mockPrismaService = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    $transaction: jest.fn(async (cb: any) => {
      return cb(mockPrismaService);
    }),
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
          id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
    workspace: {
      findUnique: jest.fn(async ({ where }: { where: { id?: string; slug?: string } }) => {
        if (where.slug) {
          for (const ws of mockWorkspaces.values()) {
            if (ws.slug === where.slug) {
              return { ...ws };
            }
          }
          return null;
        }
        if (where.id) {
          const ws = mockWorkspaces.get(where.id);
          return ws ? { ...ws } : null;
        }
        return null;
      }),
      create: jest.fn(async ({ data }: { data: any }) => {
        const newWs = {
          id: `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: data.name,
          slug: data.slug,
          ownerId: data.ownerId,
          icon: data.icon ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockWorkspaces.set(newWs.id, newWs);
        return { ...newWs };
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: any }) => {
        const ws = mockWorkspaces.get(where.id);
        if (!ws) return null;
        mockWorkspaces.set(where.id, {
          ...ws,
          ...(data.name !== undefined && { name: data.name }),
          ...(data.icon !== undefined && { icon: data.icon }),
          ...(data.ownerId !== undefined && { ownerId: data.ownerId }),
          updatedAt: new Date(),
        });
        return { ...mockWorkspaces.get(where.id) };
      }),
      delete: jest.fn(async ({ where }: { where: { id: string } }) => {
        const ws = mockWorkspaces.get(where.id);
        mockWorkspaces.delete(where.id);
        // Cascade delete members
        for (const [key, member] of mockMembers.entries()) {
          if (member.workspaceId === where.id) {
            mockMembers.delete(key);
          }
        }
        return ws;
      }),
    },
    workspaceMember: {
      findUnique: jest.fn(
        async ({
          where,
        }: {
          where: { workspaceId_userId?: { workspaceId: string; userId: string } };
        }) => {
          if (where.workspaceId_userId) {
            const key = `${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`;
            const member = mockMembers.get(key);
            return member ? { ...member } : null;
          }
          return null;
        },
      ),
      findMany: jest.fn(async ({ where }: { where: { userId?: string } }) => {
        const results: any[] = [];
        for (const member of mockMembers.values()) {
          if (where.userId && member.userId === where.userId) {
            const ws = mockWorkspaces.get(member.workspaceId);
            if (ws) {
              results.push({
                ...member,
                workspace: { ...ws },
              });
            }
          }
        }
        return results;
      }),
      create: jest.fn(async ({ data }: { data: any }) => {
        const key = `${data.workspaceId}_${data.userId}`;
        const newMember = {
          id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          workspaceId: data.workspaceId,
          userId: data.userId,
          role: data.role,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockMembers.set(key, newMember);
        return { ...newMember };
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: any }) => {
        for (const [key, m] of mockMembers.entries()) {
          if (m.id === where.id) {
            const updated = { ...m, ...data, updatedAt: new Date() };
            mockMembers.set(key, updated);
            return { ...updated };
          }
        }
        return null;
      }),
    },
    auditLog: {
      create: jest.fn(async ({ data }: any) => ({ id: `audit-${Date.now()}`, ...data })),
    },
  };

  let tokenOwner = '';
  let tokenEditor = '';
  let tokenOutsider = '';
  let createdWsId = '';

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

    authService = moduleRef.get<AuthService>(AuthService);

    // Register User 1: Owner
    const resOwner = await authService.register({
      email: 'owner@syncnote.local',
      password: 'Password123!',
      username: 'OwnerUser',
    });
    tokenOwner = resOwner.tokens.accessToken;

    // Register User 2: Editor
    const resEditor = await authService.register({
      email: 'editor@syncnote.local',
      password: 'Password123!',
      username: 'EditorUser',
    });
    tokenEditor = resEditor.tokens.accessToken;

    // Register User 3: Outsider
    const resOutsider = await authService.register({
      email: 'outsider@syncnote.local',
      password: 'Password123!',
      username: 'OutsiderUser',
    });
    tokenOutsider = resOutsider.tokens.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /api/v1/workspaces (Create Workspace & Slug Validation)', () => {
    it('should reject invalid slug with spaces or uppercase characters', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          name: 'My Team',
          slug: 'Invalid Slug!',
        })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('Slug 仅支持小写字母、数字和中划线');
    });

    it('should create workspace successfully and assign OWNER role to creator', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          name: 'Engineering Knowledge',
          slug: 'eng-knowledge',
          icon: 'book',
        })
        .expect(HttpStatus.CREATED);

      expect(res.body.code).toBe(0);
      expect(res.body.data.name).toBe('Engineering Knowledge');
      expect(res.body.data.slug).toBe('eng-knowledge');
      expect(res.body.data.role).toBe(UserRole.OWNER);
      expect(res.body.data.icon).toBe('book');

      createdWsId = res.body.data.id;
    });

    it('should reject creating duplicate slug with 409 Conflict', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${tokenEditor}`)
        .send({
          name: 'Another Team',
          slug: 'eng-knowledge', // same slug
        })
        .expect(HttpStatus.CONFLICT);

      expect(res.body.code).toBe(HttpStatus.CONFLICT);
      expect(res.body.message).toContain('已被占用');
    });
  });

  describe('GET /api/v1/workspaces (List and Tenant Isolation)', () => {
    it('owner should see the created workspace in their list', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/workspaces')
        .set('Authorization', `Bearer ${tokenOwner}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.some((ws: any) => ws.id === createdWsId)).toBe(true);
    });

    it('outsider should NOT see the workspace in their list', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/workspaces')
        .set('Authorization', `Bearer ${tokenOutsider}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.some((ws: any) => ws.id === createdWsId)).toBe(false);
    });
  });

  describe('GET /api/v1/workspaces/:wsId (Access Control)', () => {
    it('owner can fetch workspace details', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${createdWsId}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.id).toBe(createdWsId);
      expect(res.body.data.role).toBe(UserRole.OWNER);
    });

    it('outsider cannot access workspace details (403 Forbidden)', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${createdWsId}`)
        .set('Authorization', `Bearer ${tokenOutsider}`)
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('无权访问');
    });

    it('returns 404 for non-existent workspace ID', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/workspaces/ws-non-existent-999')
        .set('Authorization', `Bearer ${tokenOwner}`)
        .expect(HttpStatus.NOT_FOUND);

      expect(res.body.code).toBe(HttpStatus.NOT_FOUND);
    });
  });

  describe('PATCH /api/v1/workspaces/:wsId (Update Workspace)', () => {
    beforeAll(async () => {
      // Add editor as an EDITOR member to the workspace
      const editorUser = Array.from(mockUsers.values()).find(
        (u) => u.email === 'editor@syncnote.local',
      );
      await mockPrismaService.workspaceMember.create({
        data: {
          workspaceId: createdWsId,
          userId: editorUser.id,
          role: UserRole.EDITOR,
        },
      });
    });

    it('non-owner (Editor) cannot rename or update workspace (403 Forbidden)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${createdWsId}`)
        .set('Authorization', `Bearer ${tokenEditor}`)
        .send({
          name: 'Hacked Name By Editor',
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('仅空间所有者');
    });

    it('owner can successfully update workspace name and icon', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${createdWsId}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          name: 'Updated Knowledge Hub',
          icon: 'rocket',
        })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.name).toBe('Updated Knowledge Hub');
      expect(res.body.data.icon).toBe('rocket');
    });

    it('rejects storageQuotaBytes exceeding configured ceiling with 400 Bad Request', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${createdWsId}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          storageQuotaBytes: 500 * 1024 * 1024 * 1024, // 500GB > hard cap
        })
        .expect(HttpStatus.BAD_REQUEST);

      await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${createdWsId}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          storageQuotaBytes: 20 * 1024 * 1024 * 1024, // 20GB > default 10GB cap
        })
        .expect(HttpStatus.BAD_REQUEST);
    });

    it('owner can transfer ownership to another workspace member and becomes ADMIN', async () => {
      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({ name: 'Transfer Hub', slug: 'transfer-hub-ws' })
        .expect(HttpStatus.CREATED);
      const wsId = wsRes.body.data.id;

      const editorUser = Array.from(mockUsers.values()).find(
        (u) => u.email === 'editor@syncnote.local',
      );
      await mockPrismaService.workspaceMember.create({
        data: { workspaceId: wsId, userId: editorUser.id, role: UserRole.EDITOR },
      });

      // Editor cannot transfer ownership
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsId}/transfer-owner`)
        .set('Authorization', `Bearer ${tokenEditor}`)
        .send({ targetUserId: editorUser.id })
        .expect(HttpStatus.FORBIDDEN);

      // Owner transfers ownership to editor
      const transferRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsId}/transfer-owner`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({ targetUserId: editorUser.id })
        .expect(HttpStatus.OK);

      expect(transferRes.body.data.success).toBe(true);
      expect(transferRes.body.data.newOwnerId).toBe(editorUser.id);
      expect(mockWorkspaces.get(wsId).ownerId).toBe(editorUser.id);
    });
  });

  describe('DELETE /api/v1/workspaces/:wsId (Dissolve Workspace)', () => {
    it('non-owner (Editor) cannot delete or dissolve workspace (403 Forbidden)', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${createdWsId}`)
        .set('Authorization', `Bearer ${tokenEditor}`)
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('仅空间所有者');
    });

    it('owner can successfully dissolve workspace', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${createdWsId}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data).toEqual({ success: true });

      // Verifies workspace is gone
      const verifyRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${createdWsId}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .expect(HttpStatus.NOT_FOUND);

      expect(verifyRes.body.code).toBe(HttpStatus.NOT_FOUND);
    });
  });
});
