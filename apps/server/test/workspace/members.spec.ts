import { HttpStatus, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { UserRole } from '@syncnote/shared';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TransformInterceptor, GlobalExceptionFilter } from '../../src/common';
import { AuthService } from '../../src/modules/auth/auth.service';
import { WorkspaceService } from '../../src/modules/workspace/workspace.service';

describe('Workspace Members Module (RBAC, Invitations, Role Updates & Eviction)', () => {
  let app: INestApplication;
  let authService: AuthService;
  let workspaceService: WorkspaceService;

  const mockUsers = new Map<string, any>();
  const mockWorkspaces = new Map<string, any>();
  const mockMembers = new Map<string, any>(); // key: member.id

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
        const updated = {
          ...ws,
          ...(data.name !== undefined && { name: data.name }),
          ...(data.icon !== undefined && { icon: data.icon }),
          ...(data.ownerId !== undefined && { ownerId: data.ownerId }),
          updatedAt: new Date(),
        };
        mockWorkspaces.set(where.id, updated);
        return { ...updated };
      }),
      delete: jest.fn(async ({ where }: { where: { id: string } }) => {
        const ws = mockWorkspaces.get(where.id);
        mockWorkspaces.delete(where.id);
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
          where: {
            workspaceId_userId?: { workspaceId: string; userId: string };
            id?: string;
          };
        }) => {
          if (where.workspaceId_userId) {
            const { workspaceId, userId } = where.workspaceId_userId;
            for (const member of mockMembers.values()) {
              if (member.workspaceId === workspaceId && member.userId === userId) {
                const u = mockUsers.get(member.userId);
                return { ...member, user: u ? { ...u } : undefined };
              }
            }
            return null;
          }
          if (where.id) {
            const member = mockMembers.get(where.id);
            if (!member) return null;
            const u = mockUsers.get(member.userId);
            return { ...member, user: u ? { ...u } : undefined };
          }
          return null;
        },
      ),
      findFirst: jest.fn(
        async ({
          where,
          include,
        }: {
          where: { id?: string; userId?: string | { not?: string }; workspaceId?: string; role?: string };
          include?: { user?: boolean };
        }) => {
          for (const member of mockMembers.values()) {
            let match = true;
            if (where.id && member.id !== where.id) match = false;
            if (where.userId) {
              if (typeof where.userId === 'string') {
                if (member.userId !== where.userId) match = false;
              } else if (where.userId.not) {
                if (member.userId === where.userId.not) match = false;
              }
            }
            if (where.workspaceId && member.workspaceId !== where.workspaceId) match = false;
            if (where.role && member.role !== where.role) match = false;

            if (match) {
              const res = { ...member };
              if (include?.user) {
                res.user = mockUsers.get(member.userId) ? { ...mockUsers.get(member.userId) } : null;
              }
              return res;
            }
          }
          return null;
        },
      ),
      findMany: jest.fn(
        async ({
          where,
          include,
          orderBy,
        }: {
          where: { workspaceId?: string; userId?: string };
          include?: { user?: boolean; workspace?: boolean };
          orderBy?: any;
        }) => {
          const results: any[] = [];
          for (const member of mockMembers.values()) {
            let match = true;
            if (where.workspaceId && member.workspaceId !== where.workspaceId) match = false;
            if (where.userId && member.userId !== where.userId) match = false;

            if (match) {
              const res = { ...member };
              if (include?.user) {
                res.user = mockUsers.get(member.userId) ? { ...mockUsers.get(member.userId) } : null;
              }
              if (include?.workspace) {
                res.workspace = mockWorkspaces.get(member.workspaceId)
                  ? { ...mockWorkspaces.get(member.workspaceId) }
                  : null;
              }
              results.push(res);
            }
          }
          return results;
        },
      ),
      create: jest.fn(async ({ data, include }: { data: any; include?: { user?: boolean } }) => {
        const id = `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const newMember = {
          id,
          workspaceId: data.workspaceId,
          userId: data.userId,
          role: data.role,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockMembers.set(id, newMember);
        const res: any = { ...newMember };
        if (include?.user) {
          res.user = mockUsers.get(data.userId) ? { ...mockUsers.get(data.userId) } : null;
        }
        return res;
      }),
      update: jest.fn(async ({ where, data, include }: { where: { id: string }; data: any; include?: { user?: boolean } }) => {
        const member = mockMembers.get(where.id);
        if (!member) return null;
        const updated = {
          ...member,
          ...(data.role !== undefined && { role: data.role }),
          updatedAt: new Date(),
        };
        mockMembers.set(where.id, updated);
        const res: any = { ...updated };
        if (include?.user) {
          res.user = mockUsers.get(member.userId) ? { ...mockUsers.get(member.userId) } : null;
        }
        return res;
      }),
      delete: jest.fn(async ({ where }: { where: { id: string } }) => {
        const member = mockMembers.get(where.id);
        mockMembers.delete(where.id);
        return member;
      }),
      count: jest.fn(async ({ where }: { where: { workspaceId?: string; role?: string } }) => {
        let count = 0;
        for (const member of mockMembers.values()) {
          let match = true;
          if (where.workspaceId && member.workspaceId !== where.workspaceId) match = false;
          if (where.role && member.role !== where.role) match = false;
          if (match) count++;
        }
        return count;
      }),
    },
  };

  let tokenOwner = '';
  let tokenAdmin = '';
  let tokenEditor = '';
  let tokenViewer = '';
  let tokenOutsider = '';

  let userOwner: any;
  let userAdmin: any;
  let userEditor: any;
  let userViewer: any;
  let userCandidate: any;
  let userOutsider: any;

  let workspaceId = '';
  let memberAdminId = '';
  let memberEditorId = '';
  let memberViewerId = '';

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
    workspaceService = moduleRef.get<WorkspaceService>(WorkspaceService);

    // Register users
    const resOwner = await authService.register({
      email: 'owner@syncnote.local',
      password: 'Password123!',
      username: 'AliceOwner',
    });
    tokenOwner = resOwner.tokens.accessToken;
    userOwner = resOwner.user;

    const resAdmin = await authService.register({
      email: 'admin@syncnote.local',
      password: 'Password123!',
      username: 'BobAdmin',
    });
    tokenAdmin = resAdmin.tokens.accessToken;
    userAdmin = resAdmin.user;

    const resEditor = await authService.register({
      email: 'editor@syncnote.local',
      password: 'Password123!',
      username: 'CharlieEditor',
    });
    tokenEditor = resEditor.tokens.accessToken;
    userEditor = resEditor.user;

    const resViewer = await authService.register({
      email: 'viewer@syncnote.local',
      password: 'Password123!',
      username: 'DaveViewer',
    });
    tokenViewer = resViewer.tokens.accessToken;
    userViewer = resViewer.user;

    const resCandidate = await authService.register({
      email: 'candidate@syncnote.local',
      password: 'Password123!',
      username: 'EveCandidate',
    });
    userCandidate = resCandidate.user;

    const resOutsider = await authService.register({
      email: 'outsider@syncnote.local',
      password: 'Password123!',
      username: 'FrankOutsider',
    });
    tokenOutsider = resOutsider.tokens.accessToken;
    userOutsider = resOutsider.user;

    // Create a workspace via Owner
    const createWsRes = await request(app.getHttpServer())
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${tokenOwner}`)
      .send({
        name: 'Team Workspace',
        slug: 'team-ws',
      })
      .expect(HttpStatus.CREATED);

    workspaceId = createWsRes.body.data.id;

    // Add Admin, Editor, Viewer into workspace
    const mAdmin = await mockPrismaService.workspaceMember.create({
      data: {
        workspaceId,
        userId: userAdmin.id,
        role: UserRole.ADMIN,
      },
    });
    memberAdminId = mAdmin.id;

    const mEditor = await mockPrismaService.workspaceMember.create({
      data: {
        workspaceId,
        userId: userEditor.id,
        role: UserRole.EDITOR,
      },
    });
    memberEditorId = mEditor.id;

    const mViewer = await mockPrismaService.workspaceMember.create({
      data: {
        workspaceId,
        userId: userViewer.id,
        role: UserRole.VIEWER,
      },
    });
    memberViewerId = mViewer.id;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('WorkspaceRoleGuard & RBAC Authorization Checks', () => {
    it('rejects unauthenticated requests with 401 Unauthorized', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${workspaceId}/members`)
        .expect(HttpStatus.UNAUTHORIZED);
    });

    it('rejects outsider from accessing workspace members with 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenOutsider}`)
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('无权访问');
    });

    it('returns 404 for member requests on non-existent workspace', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/workspaces/ws-does-not-exist/members')
        .set('Authorization', `Bearer ${tokenOwner}`)
        .expect(HttpStatus.NOT_FOUND);

      expect(res.body.code).toBe(HttpStatus.NOT_FOUND);
      expect(res.body.message).toContain('工作空间不存在');
    });

    it('blocks EDITOR from inviting members with 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenEditor}`)
        .send({
          email: 'candidate@syncnote.local',
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('权限不足');
    });

    it('blocks VIEWER from inviting members with 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenViewer}`)
        .send({
          email: 'candidate@syncnote.local',
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('权限不足');
    });

    it('blocks EDITOR from adjusting member roles with 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${workspaceId}/members/${memberViewerId}`)
        .set('Authorization', `Bearer ${tokenEditor}`)
        .send({
          role: UserRole.EDITOR,
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('权限不足');
    });

    it('blocks EDITOR from removing members with 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${workspaceId}/members/${memberViewerId}`)
        .set('Authorization', `Bearer ${tokenEditor}`)
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('权限不足');
    });
  });

  describe('POST /api/v1/workspaces/:wsId/members (Invite Member)', () => {
    it('rejects invite with invalid email format', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          email: 'not-an-email',
        })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.code).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('邮箱格式不正确');
    });

    it('returns 404 when inviting a non-existent user email', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          email: 'unknown-user-999@syncnote.local',
        })
        .expect(HttpStatus.NOT_FOUND);

      expect(res.body.code).toBe(HttpStatus.NOT_FOUND);
      expect(res.body.message).toContain('未找到指定邮箱的用户');
    });

    it('returns 409 Conflict when inviting an existing member', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          email: 'editor@syncnote.local',
        })
        .expect(HttpStatus.CONFLICT);

      expect(res.body.code).toBe(HttpStatus.CONFLICT);
      expect(res.body.message).toContain('已是工作空间成员');
    });

    it('Admin cannot invite member with role OWNER (403 Forbidden)', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          email: 'candidate@syncnote.local',
          role: UserRole.OWNER,
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('只有所有者');
    });

    it('Admin can successfully invite member defaulting to EDITOR role', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          email: 'candidate@syncnote.local',
        })
        .expect(HttpStatus.CREATED);

      expect(res.body.code).toBe(0);
      expect(res.body.data.email).toBe('candidate@syncnote.local');
      expect(res.body.data.username).toBe('EveCandidate');
      expect(res.body.data.role).toBe(UserRole.EDITOR);
      expect(res.body.data.joinedAt).toBeDefined();
    });
  });

  describe('GET /api/v1/workspaces/:wsId/members (List Workspace Members)', () => {
    it('VIEWER can successfully list all members', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenViewer}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(4);

      const roles = res.body.data.map((m: any) => m.role);
      expect(roles).toContain(UserRole.OWNER);
      expect(roles).toContain(UserRole.ADMIN);
      expect(roles).toContain(UserRole.EDITOR);
      expect(roles).toContain(UserRole.VIEWER);

      const sample = res.body.data[0];
      expect(sample).toHaveProperty('id');
      expect(sample).toHaveProperty('userId');
      expect(sample).toHaveProperty('username');
      expect(sample).toHaveProperty('email');
      expect(sample).toHaveProperty('role');
      expect(sample).toHaveProperty('joinedAt');
    });
  });

  describe('PATCH /api/v1/workspaces/:wsId/members/:mId (Adjust Member Role)', () => {
    it('returns 404 when adjusting a non-existent member', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${workspaceId}/members/m-nonexistent-999`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          role: UserRole.VIEWER,
        })
        .expect(HttpStatus.NOT_FOUND);

      expect(res.body.code).toBe(HttpStatus.NOT_FOUND);
      expect(res.body.message).toContain('工作空间成员不存在');
    });

    it('Admin cannot modify Owner role (403 Forbidden)', async () => {
      // Find Owner member id
      const ownerMember = Array.from(mockMembers.values()).find(
        (m) => m.userId === userOwner.id && m.workspaceId === workspaceId,
      );

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${workspaceId}/members/${ownerMember.id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          role: UserRole.EDITOR,
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('管理员无权修改所有者');
    });

    it('Admin cannot promote anyone to Owner (403 Forbidden)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${workspaceId}/members/${memberEditorId}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          role: UserRole.OWNER,
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('只有所有者');
    });

    it('strictly prevents downgrading the last Owner', async () => {
      const ownerMember = Array.from(mockMembers.values()).find(
        (m) => m.userId === userOwner.id && m.workspaceId === workspaceId,
      );

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${workspaceId}/members/${ownerMember.id}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          role: UserRole.ADMIN,
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('必须保留至少一位所有者');
    });

    it('Admin can adjust Editor to Viewer', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${workspaceId}/members/${memberEditorId}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({
          role: UserRole.VIEWER,
        })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.id).toBe(memberEditorId);
      expect(res.body.data.role).toBe(UserRole.VIEWER);
    });

    it('Owner can adjust Viewer back to Admin', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${workspaceId}/members/${memberEditorId}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          role: UserRole.ADMIN,
        })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.role).toBe(UserRole.ADMIN);
    });
  });

  describe('DELETE /api/v1/workspaces/:wsId/members/:mId (Remove Member)', () => {
    it('returns 404 when removing non-existent member', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${workspaceId}/members/m-nonexistent-999`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .expect(HttpStatus.NOT_FOUND);

      expect(res.body.code).toBe(HttpStatus.NOT_FOUND);
      expect(res.body.message).toContain('工作空间成员不存在');
    });

    it('strictly forbids removing the Owner (403 Forbidden)', async () => {
      const ownerMember = Array.from(mockMembers.values()).find(
        (m) => m.userId === userOwner.id && m.workspaceId === workspaceId,
      );

      const res = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${workspaceId}/members/${ownerMember.id}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('不可移除空间所有者');
    });

    it('strictly forbids Owner from self-removing or removing Owner (403 Forbidden)', async () => {
      const ownerMember = Array.from(mockMembers.values()).find(
        (m) => m.userId === userOwner.id && m.workspaceId === workspaceId,
      );

      const res = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${workspaceId}/members/${ownerMember.id}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('不可移除空间所有者');
    });

    it('Admin cannot remove another Admin (403 Forbidden)', async () => {
      // memberEditorId was promoted to ADMIN above
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${workspaceId}/members/${memberEditorId}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('管理员无权移除其他管理员');
    });

    it('Admin can remove Viewer (200 OK)', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${workspaceId}/members/${memberViewerId}`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data).toEqual({ success: true });

      // Verifies Viewer is removed
      const listRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .expect(HttpStatus.OK);

      expect(listRes.body.data.some((m: any) => m.id === memberViewerId)).toBe(false);
    });

    it('Owner can remove Admin (200 OK)', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${workspaceId}/members/${memberAdminId}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data).toEqual({ success: true });

      // Removed user can no longer access workspace member endpoints (403 Forbidden)
      await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(HttpStatus.FORBIDDEN);
    });
  });

  describe('Edge Cases & Defense-in-Depth Verification', () => {
    let secondOwnerUser: any;
    let secondOwnerMemberId = '';
    let tokenSecondOwner = '';

    beforeAll(async () => {
      // Register a second member candidate
      const res = await authService.register({
        email: 'second-owner@syncnote.local',
        password: 'Password123!',
        username: 'SecondOwner',
      });
      secondOwnerUser = res.user;
      tokenSecondOwner = res.tokens.accessToken;

      // Primary owner cannot directly invite member with role OWNER
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          email: 'second-owner@syncnote.local',
          role: UserRole.OWNER,
        })
        .expect(HttpStatus.BAD_REQUEST);

      // Primary owner invites second user as ADMIN
      const inviteRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          email: 'second-owner@syncnote.local',
          role: UserRole.ADMIN,
        })
        .expect(HttpStatus.CREATED);

      secondOwnerMemberId = inviteRes.body.data.id;
    });

    it('rejects duplicate member invite even with different casing or trailing spaces (409 Conflict)', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${workspaceId}/members`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          email: '   SECOND-OWNER@syncnote.local   ',
        })
        .expect(HttpStatus.CONFLICT);

      expect(res.body.code).toBe(HttpStatus.CONFLICT);
      expect(res.body.message).toContain('已是工作空间成员');
    });

    it('non-owner ADMIN cannot transfer ownership to someone else (403 Forbidden)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${workspaceId}/members/${memberEditorId}`)
        .set('Authorization', `Bearer ${tokenSecondOwner}`)
        .send({
          role: UserRole.OWNER,
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('只有所有者');
    });

    it('non-owner ADMIN cannot remove the Owner (403 Forbidden)', async () => {
      const primaryOwnerMember = Array.from(mockMembers.values()).find(
        (m) => m.userId === userOwner.id && m.workspaceId === workspaceId,
      );

      const res = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${workspaceId}/members/${primaryOwnerMember.id}`)
        .set('Authorization', `Bearer ${tokenSecondOwner}`)
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.code).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('不可移除空间所有者');
    });

    it('Owner transferring ownership atomically updates ownerId and demotes previous owner to ADMIN', async () => {
      // Owner transfers ownership to secondOwnerUser
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${workspaceId}/members/${secondOwnerMemberId}`)
        .set('Authorization', `Bearer ${tokenOwner}`)
        .send({
          role: UserRole.OWNER,
        })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.role).toBe(UserRole.OWNER);

      // Verify workspace.ownerId has transitioned to secondOwnerUser.id
      const wsDetails = await mockPrismaService.workspace.findUnique({
        where: { id: workspaceId },
      });
      expect(wsDetails.ownerId).toBe(secondOwnerUser.id);

      // Verify previous owner AliceOwner was demoted to ADMIN in members
      const prevOwnerMember = Array.from(mockMembers.values()).find(
        (m) => m.userId === userOwner.id && m.workspaceId === workspaceId,
      );
      expect(prevOwnerMember.role).toBe(UserRole.ADMIN);

      // Verify there is strictly ONE member with role OWNER in the workspace
      const allOwners = Array.from(mockMembers.values()).filter(
        (m) => m.workspaceId === workspaceId && m.role === UserRole.OWNER,
      );
      expect(allOwners.length).toBe(1);
    });

    it('service-layer defense: rejects EDITOR from calling addMember directly', async () => {
      await expect(
        workspaceService.addMember(workspaceId, userCandidate.id, {
          email: 'outsider@syncnote.local',
        }),
      ).rejects.toThrow('权限不足');
    });

    it('service-layer defense: rejects EDITOR from calling updateMemberRole directly', async () => {
      await expect(
        workspaceService.updateMemberRole(workspaceId, userCandidate.id, secondOwnerMemberId, {
          role: UserRole.VIEWER,
        }),
      ).rejects.toThrow('权限不足');
    });

    it('service-layer defense: rejects EDITOR from calling removeMember directly', async () => {
      await expect(
        workspaceService.removeMember(workspaceId, userCandidate.id, secondOwnerMemberId),
      ).rejects.toThrow('权限不足');
    });
  });
});
