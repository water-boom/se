import { HttpStatus, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { DocPermission, UserRole } from '@syncnote/shared';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TransformInterceptor, GlobalExceptionFilter } from '../../src/common';
import { AuthService } from '../../src/modules/auth/auth.service';

describe('Document Move & Reorder Module (PATCH /api/v1/documents/:docId/move)', () => {
  let app: INestApplication;
  let authService: AuthService;

  const mockUsers = new Map<string, any>();
  const mockWorkspaces = new Map<string, any>();
  const mockMembers = new Map<string, any>(); // key: `${workspaceId}_${userId}`
  const mockDocuments = new Map<string, any>(); // key: doc.id
  const mockVersions = new Map<string, any>();
  const mockAcls = new Map<string, any>(); // key: `${docId}_${userId}`

  const mockPrismaService = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    $transaction: jest.fn(async (cb: any) => cb(mockPrismaService)),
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
    },
    workspaceMember: {
      findUnique: jest.fn(
        async ({
          where,
        }: {
          where: {
            id?: string;
            workspaceId_userId?: { workspaceId: string; userId: string };
          };
        }) => {
          if (where.workspaceId_userId) {
            const key = `${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`;
            const member = mockMembers.get(key);
            return member ? { ...member } : null;
          }
          if (where.id) {
            for (const member of mockMembers.values()) {
              if (member.id === where.id) {
                return { ...member };
              }
            }
          }
          return null;
        },
      ),
      create: jest.fn(async ({ data }: { data: any }) => {
        const user = mockUsers.get(data.userId);
        const newMember = {
          id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          workspaceId: data.workspaceId,
          userId: data.userId,
          role: data.role || UserRole.EDITOR,
          user: user ? { ...user } : undefined,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        const key = `${newMember.workspaceId}_${newMember.userId}`;
        mockMembers.set(key, newMember);
        return { ...newMember };
      }),
    },
    document: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
        const doc = mockDocuments.get(where.id);
        return doc ? { ...doc } : null;
      }),
      findFirst: jest.fn(async ({ where, orderBy }: any) => {
        let docs = Array.from(mockDocuments.values());
        if (where) {
          if (where.workspaceId !== undefined) {
            docs = docs.filter((d) => d.workspaceId === where.workspaceId);
          }
          if (where.parentId !== undefined) {
            docs = docs.filter((d) => d.parentId === where.parentId);
          }
          if (where.isDeleted !== undefined) {
            docs = docs.filter((d) => d.isDeleted === where.isDeleted);
          }
          if (where.id) {
            if (where.id.not !== undefined) {
              docs = docs.filter((d) => d.id !== where.id.not);
            }
          }
        }
        if (orderBy) {
          const rules = Array.isArray(orderBy) ? orderBy : [orderBy];
          docs.sort((a, b) => {
            for (const rule of rules) {
              if (rule.rank) {
                const comp =
                  rule.rank === 'desc'
                    ? a.rank < b.rank
                      ? 1
                      : a.rank > b.rank
                        ? -1
                        : 0
                    : a.rank > b.rank
                      ? 1
                      : a.rank < b.rank
                        ? -1
                        : 0;
                if (comp !== 0) return comp;
              }
            }
            return 0;
          });
        }
        return docs[0] ? { ...docs[0] } : null;
      }),
      findMany: jest.fn(async ({ where, select }: any) => {
        let docs = Array.from(mockDocuments.values());
        if (where) {
          if (where.workspaceId !== undefined) {
            docs = docs.filter((d) => d.workspaceId === where.workspaceId);
          }
          if (where.isDeleted !== undefined) {
            docs = docs.filter((d) => d.isDeleted === where.isDeleted);
          }
          if (where.isLocked !== undefined) {
            docs = docs.filter((d) => d.isLocked === where.isLocked);
          }
          if (where.isRestricted !== undefined) {
            docs = docs.filter((d) => d.isRestricted === where.isRestricted);
          }
          if (where.id) {
            if (where.id.in) {
              const idSet = new Set(where.id.in);
              docs = docs.filter((d) => idSet.has(d.id));
            }
            if (where.id.not !== undefined) {
              docs = docs.filter((d) => d.id !== where.id.not);
            }
          }
          if (where.treePath) {
            if (where.treePath.startsWith) {
              docs = docs.filter((d) => d.treePath && d.treePath.startsWith(where.treePath.startsWith));
            }
          }
        }
        if (select) {
          return docs.map((d) => {
            const selected: any = {};
            for (const key of Object.keys(select)) {
              if (select[key]) selected[key] = d[key];
            }
            return selected;
          });
        }
        return docs.map((d) => ({ ...d }));
      }),
      create: jest.fn(async ({ data }: any) => {
        const newDoc = {
          id: data.id || `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          workspaceId: data.workspaceId,
          parentId: data.parentId ?? null,
          treePath: data.treePath,
          rank: data.rank,
          title: data.title ?? '无标题',
          contentAst: data.contentAst ?? { type: 'doc', content: [] },
          contentMd: data.contentMd ?? '',
          currentVersion: data.currentVersion ?? 1,
          isRestricted: data.isRestricted ?? false,
          isLocked: data.isLocked ?? false,
          lockedBy: data.lockedBy ?? null,
          isDeleted: data.isDeleted ?? false,
          createdBy: data.createdBy,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockDocuments.set(newDoc.id, newDoc);
        return { ...newDoc };
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const doc = mockDocuments.get(where.id);
        if (!doc) return null;
        const updated = {
          ...doc,
          ...data,
          updatedAt: new Date(),
        };
        mockDocuments.set(where.id, updated);
        return { ...updated };
      }),
    },
    documentVersion: {
      create: jest.fn(async ({ data }: any) => {
        const newVer = {
          id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          docId: data.docId,
          versionNum: data.versionNum,
          title: data.title,
          contentAst: data.contentAst,
          contentMd: data.contentMd,
          changeNote: data.changeNote ?? null,
          authorId: data.authorId,
          createdAt: new Date(),
        };
        mockVersions.set(`${newVer.docId}_${newVer.versionNum}`, newVer);
        return { ...newVer };
      }),
    },
    documentAcl: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.docId_userId) {
          const key = `${where.docId_userId.docId}_${where.docId_userId.userId}`;
          const acl = mockAcls.get(key);
          return acl ? { ...acl } : null;
        }
        return null;
      }),
      findMany: jest.fn(async ({ where }: any) => {
        let acls = Array.from(mockAcls.values());
        if (where?.userId) {
          acls = acls.filter((a) => a.userId === where.userId);
        }
        if (where?.docId?.in) {
          const idSet = new Set(where.docId.in);
          acls = acls.filter((a) => idSet.has(a.docId));
        }
        return acls.map((a) => ({ ...a }));
      }),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrismaService)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();

    authService = moduleFixture.get<AuthService>(AuthService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    mockUsers.clear();
    mockWorkspaces.clear();
    mockMembers.clear();
    mockDocuments.clear();
    mockVersions.clear();
    mockAcls.clear();
  });

  async function registerAndLogin(email: string, role: UserRole = UserRole.EDITOR) {
    const userRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'Password123!',
        username: email.split('@')[0],
      });
    const token = userRes.body.data.tokens.accessToken;
    const user = userRes.body.data.user;
    return { token, user };
  }

  describe('PATCH /api/v1/documents/:docId/move', () => {
    it('1. Intra-level reordering (same parent): updates rank between prevRank and nextRank, treePath remains identical', async () => {
      const { token: ownerToken, user: owner } = await registerAndLogin('owner-move1@test.com', UserRole.OWNER);

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Move WS', slug: 'move-ws-1' });
      const wsId = wsRes.body.data.id;

      // Create 3 documents at root
      const docA = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, title: 'Doc A' })).body.data;

      const docB = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, title: 'Doc B' })).body.data;

      const docC = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, title: 'Doc C' })).body.data;

      // Move docC between docA and docB at root (targetParentId: null)
      const moveRes = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${docC.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: null,
          prevRank: docA.rank,
          nextRank: docB.rank,
        });

      expect(moveRes.status).toBe(HttpStatus.OK);
      expect(moveRes.body.data.parentId).toBeNull();
      expect(moveRes.body.data.treePath).toBe(`/${docC.id}/`);
      expect(moveRes.body.data.rank > docA.rank).toBe(true);
      expect(moveRes.body.data.rank < docB.rank).toBe(true);
    });

    it('2. Inter-level move (root to subfolder): updates parentId, rank, and cascades new treePath to all descendants', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-move2@test.com', UserRole.OWNER);

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Move Tree WS', slug: 'move-ws-2' });
      const wsId = wsRes.body.data.id;

      // Create Folder P at root
      const folderP = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, title: 'Folder P' })).body.data;

      // Create Document A at root
      const docA = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, title: 'Doc A' })).body.data;

      // Create Child B under Doc A
      const childB = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, parentId: docA.id, title: 'Child B' })).body.data;

      // Create Grandchild C under Child B
      const grandchildC = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, parentId: childB.id, title: 'Grandchild C' })).body.data;

      expect(docA.treePath).toBe(`/${docA.id}/`);
      expect(childB.treePath).toBe(`/${docA.id}/${childB.id}/`);
      expect(grandchildC.treePath).toBe(`/${docA.id}/${childB.id}/${grandchildC.id}/`);

      // Move Doc A into Folder P
      const moveRes = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${docA.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: folderP.id,
        });

      expect(moveRes.status).toBe(HttpStatus.OK);
      expect(moveRes.body.data.parentId).toBe(folderP.id);
      expect(moveRes.body.data.treePath).toBe(`/${folderP.id}/${docA.id}/`);

      // Verify that Child B and Grandchild C had their treePath cascade updated
      const updatedB = (await request(app.getHttpServer())
        .get(`/api/v1/documents/${childB.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)).body.data;
      expect(updatedB.treePath).toBe(`/${folderP.id}/${docA.id}/${childB.id}/`);

      const updatedC = (await request(app.getHttpServer())
        .get(`/api/v1/documents/${grandchildC.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)).body.data;
      expect(updatedC.treePath).toBe(`/${folderP.id}/${docA.id}/${childB.id}/${grandchildC.id}/`);
    });

    it('3. Inter-level move (subfolder to root): parentId set to null, treePath resets to /docId/ and descendants update', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-move3@test.com', UserRole.OWNER);

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Sub to Root WS', slug: 'move-ws-3' });
      const wsId = wsRes.body.data.id;

      // Parent folder
      const parent = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, title: 'Parent Folder' })).body.data;

      // Sub-doc
      const subDoc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, parentId: parent.id, title: 'Sub Doc' })).body.data;

      // Grandchild
      const grandchild = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, parentId: subDoc.id, title: 'Grandchild' })).body.data;

      // Move subDoc to root (targetParentId: null)
      const moveRes = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${subDoc.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: null,
        });

      expect(moveRes.status).toBe(HttpStatus.OK);
      expect(moveRes.body.data.parentId).toBeNull();
      expect(moveRes.body.data.treePath).toBe(`/${subDoc.id}/`);

      // Verify grandchild's path
      const updatedGrandchild = (await request(app.getHttpServer())
        .get(`/api/v1/documents/${grandchild.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)).body.data;
      expect(updatedGrandchild.treePath).toBe(`/${subDoc.id}/${grandchild.id}/`);
    });

    it('4. Cycle Detection: moving document to itself immediately throws 400 Bad Request', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-cycle1@test.com', UserRole.OWNER);

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Cycle WS 1', slug: 'cycle-ws-1' });
      const wsId = wsRes.body.data.id;

      const docA = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, title: 'Doc A' })).body.data;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${docA.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: docA.id,
        });

      expect(res.status).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('禁止将页面移动到其自身或其子孙节点下方');
    });

    it('5. Cycle Detection: moving document into its direct child throws 400 Bad Request', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-cycle2@test.com', UserRole.OWNER);

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Cycle WS 2', slug: 'cycle-ws-2' });
      const wsId = wsRes.body.data.id;

      const docA = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, title: 'Doc A' })).body.data;

      const childB = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, parentId: docA.id, title: 'Child B' })).body.data;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${docA.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: childB.id,
        });

      expect(res.status).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('禁止将页面移动到其自身或其子孙节点下方');
    });

    it('6. Cycle Detection: moving document into its deep descendant throws 400 Bad Request', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-cycle3@test.com', UserRole.OWNER);

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Cycle WS 3', slug: 'cycle-ws-3' });
      const wsId = wsRes.body.data.id;

      const docA = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, title: 'Doc A' })).body.data;

      const childB = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, parentId: docA.id, title: 'Child B' })).body.data;

      const grandchildC = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: wsId, parentId: childB.id, title: 'Grandchild C' })).body.data;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${docA.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: grandchildC.id,
        });

      expect(res.status).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('禁止将页面移动到其自身或其子孙节点下方');
    });

    it('7. Cross-workspace check (BR-05): moving document to a parent in another workspace throws 400 Bad Request', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-cross@test.com', UserRole.OWNER);

      const ws1 = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'WS 1', slug: 'cross-ws-1' })).body.data;

      const ws2 = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'WS 2', slug: 'cross-ws-2' })).body.data;

      const docInWs1 = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws1.id, title: 'Doc in WS 1' })).body.data;

      const parentInWs2 = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws2.id, title: 'Parent in WS 2' })).body.data;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${docInWs1.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: parentInWs2.id,
        });

      expect(res.status).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('父页面不属于该工作空间');
    });

    it('8. Permission check: non-workspace member is blocked with 404 Not Found (anti-probe)', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-perm1@test.com', UserRole.OWNER);
      const { token: outsiderToken } = await registerAndLogin('outsider-perm1@test.com');

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Perm WS', slug: 'perm-ws-1' })).body.data;

      const doc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Doc' })).body.data;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${outsiderToken}`)
        .send({
          targetParentId: null,
        });

      expect(res.status).toBe(HttpStatus.NOT_FOUND);
    });

    it('9. Permission check: workspace VIEWER moving document is blocked with 403 Forbidden', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-perm2@test.com', UserRole.OWNER);
      const { token: viewerToken, user: viewer } = await registerAndLogin('viewer-perm2@test.com');

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Perm WS 2', slug: 'perm-ws-2' })).body.data;

      // Add viewer as VIEWER
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: viewer.email, role: UserRole.VIEWER });

      const doc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Doc' })).body.data;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .send({
          targetParentId: null,
        });

      expect(res.status).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('只读');
    });

    it('10. Permission check: user with EDIT on moving doc but only READ on target parent is blocked with 403 Forbidden', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-perm3@test.com', UserRole.OWNER);
      const { token: editorToken, user: editor } = await registerAndLogin('editor-perm3@test.com');

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Perm WS 3', slug: 'perm-ws-3' })).body.data;

      // Add editor
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: editor.email, role: UserRole.EDITOR });

      // Doc to move (editor has EDIT)
      const doc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Doc to Move' })).body.data;

      // Parent doc that is restricted with only READ ACL for editor
      const restrictedParent = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Restricted Parent' })).body.data;

      // Mark parent restricted and grant only READ
      const parentInDb = mockDocuments.get(restrictedParent.id);
      parentInDb.isRestricted = true;
      mockAcls.set(`${restrictedParent.id}_${editor.id}`, {
        docId: restrictedParent.id,
        userId: editor.id,
        permission: 'READ',
      });

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${editorToken}`)
        .send({
          targetParentId: restrictedParent.id,
        });

      expect(res.status).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('缺少目标父页面的编辑权限');
    });

    it('11. Lock check: moving document locked by another user throws 403 Forbidden', async () => {
      const { token: ownerToken, user: owner } = await registerAndLogin('owner-lock1@test.com', UserRole.OWNER);
      const { token: editorToken, user: editor } = await registerAndLogin('editor-lock1@test.com');

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Lock WS 1', slug: 'lock-ws-1' })).body.data;

      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: editor.email, role: UserRole.EDITOR });

      const doc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Locked Doc' })).body.data;

      // Simulate lock by owner
      const docInDb = mockDocuments.get(doc.id);
      docInDb.isLocked = true;
      docInDb.lockedBy = owner.id;

      // Editor tries to move the document
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${editorToken}`)
        .send({
          targetParentId: null,
        });

      expect(res.status).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('锁定');
    });

    it('12. Lock check: moving document is unlocked, but a descendant is locked by another user -> 403 Forbidden', async () => {
      const { token: ownerToken, user: owner } = await registerAndLogin('owner-lock2@test.com', UserRole.OWNER);
      const { token: editorToken, user: editor } = await registerAndLogin('editor-lock2@test.com');

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Lock WS 2', slug: 'lock-ws-2' })).body.data;

      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: editor.email, role: UserRole.EDITOR });

      const parentDoc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Parent Doc' })).body.data;

      const childDoc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, parentId: parentDoc.id, title: 'Child Doc' })).body.data;

      // Child is locked by owner
      const childInDb = mockDocuments.get(childDoc.id);
      childInDb.isLocked = true;
      childInDb.lockedBy = owner.id;

      // Editor tries to move parentDoc
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${parentDoc.id}/move`)
        .set('Authorization', `Bearer ${editorToken}`)
        .send({
          targetParentId: null,
        });

      expect(res.status).toBe(HttpStatus.FORBIDDEN);
      expect(res.body.message).toContain('锁定');
    });

    it('13. Freeze Lock check: document locked even by CURRENT user cannot be moved until unlocked', async () => {
      const { token: ownerToken, user: owner } = await registerAndLogin('owner-lock3@test.com', UserRole.OWNER);

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Lock WS 3', slug: 'lock-ws-3' })).body.data;

      const doc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'My Locked Doc' })).body.data;

      // Current user locks the document (Freeze Lock)
      const docInDb = mockDocuments.get(doc.id);
      docInDb.isLocked = true;
      docInDb.lockedBy = owner.id;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: null,
        });

      expect(res.status).toBe(HttpStatus.FORBIDDEN);

      docInDb.isLocked = false;
      docInDb.lockedBy = null;
      const unlockedRes = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: null,
        });
      expect(unlockedRes.status).toBe(HttpStatus.OK);
    });

    it('14. LexoRank ordering error: prevRank >= nextRank throws 400 Bad Request', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-lexo@test.com', UserRole.OWNER);

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Lexo WS', slug: 'lexo-ws' })).body.data;

      const doc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Doc' })).body.data;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: null,
          prevRank: '200000',
          nextRank: '100000',
        });

      expect(res.status).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.message).toContain('必须严格小于');
    });

    it('15. Non-existent document returns 404 Not Found', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-nonexist@test.com', UserRole.OWNER);

      const res = await request(app.getHttpServer())
        .patch('/api/v1/documents/non-existent-id/move')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: null,
        });

      expect(res.status).toBe(HttpStatus.NOT_FOUND);
    });

    it('16. Non-existent target parent returns 404 Not Found', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-nonexistp@test.com', UserRole.OWNER);

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'WS NonExist P', slug: 'nonexist-p' })).body.data;

      const doc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Doc' })).body.data;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: 'non-existent-parent-id',
        });

      expect(res.status).toBe(HttpStatus.NOT_FOUND);
      expect(res.body.message).toContain('父级页面不存在');
    });

    it('17. Auto-append rank: moving document into folder with existing children without rank specification appends after last sibling', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-autoappend@test.com', UserRole.OWNER);

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Auto Append WS', slug: 'auto-append-ws' })).body.data;

      const folderP = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Folder P' })).body.data;

      const child1 = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, parentId: folderP.id, title: 'Child 1' })).body.data;

      const child2 = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, parentId: folderP.id, title: 'Child 2' })).body.data;

      expect(child1.rank < child2.rank).toBe(true);

      const docToMove = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Doc To Move' })).body.data;

      // Move into folderP WITHOUT specifying prevRank and nextRank
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${docToMove.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: folderP.id,
        });

      expect(res.status).toBe(HttpStatus.OK);
      expect(res.body.data.parentId).toBe(folderP.id);
      expect(res.body.data.rank > child2.rank).toBe(true);
      expect(res.body.data.treePath).toBe(`/${folderP.id}/${docToMove.id}/`);
    });

    it('18. Intra-level reordering within a subfolder: reorders among siblings correctly', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-subreorder@test.com', UserRole.OWNER);

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Sub Reorder WS', slug: 'sub-reorder-ws' })).body.data;

      const folder = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Folder' })).body.data;

      const subA = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, parentId: folder.id, title: 'Sub A' })).body.data;

      const subB = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, parentId: folder.id, title: 'Sub B' })).body.data;

      const subC = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, parentId: folder.id, title: 'Sub C' })).body.data;

      // Move subC between subA and subB
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${subC.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: folder.id,
          prevRank: subA.rank,
          nextRank: subB.rank,
        });

      expect(res.status).toBe(HttpStatus.OK);
      expect(res.body.data.parentId).toBe(folder.id);
      expect(res.body.data.treePath).toBe(`/${folder.id}/${subC.id}/`);
      expect(res.body.data.rank > subA.rank).toBe(true);
      expect(res.body.data.rank < subB.rank).toBe(true);
    });

    it('19. Soft-deleted target parent throws 404 Not Found', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-deletedp@test.com', UserRole.OWNER);

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Deleted P WS', slug: 'deleted-p-ws' })).body.data;

      const doc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Doc' })).body.data;

      const deletedParent = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Deleted Parent' })).body.data;

      // Mark parent as deleted
      mockDocuments.get(deletedParent.id).isDeleted = true;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: deletedParent.id,
        });

      expect(res.status).toBe(HttpStatus.NOT_FOUND);
      expect(res.body.message).toContain('父级页面不存在或已被删除');
    });

    it('20. Soft-deleted moving document throws 404 Not Found', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-deleteddoc@test.com', UserRole.OWNER);

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Deleted Doc WS', slug: 'deleted-doc-ws' })).body.data;

      const doc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Deleted Doc' })).body.data;

      // Mark doc as deleted
      mockDocuments.get(doc.id).isDeleted = true;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          targetParentId: null,
        });

      expect(res.status).toBe(HttpStatus.NOT_FOUND);
      expect(res.body.message).toContain('文档不存在或已被删除');
    });

    it('21. Moving to restricted parent without permission throws 404 Not Found (safe obfuscation)', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-obf@test.com', UserRole.OWNER);
      const { token: editorToken, user: editor } = await registerAndLogin('editor-obf@test.com');

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Obf WS', slug: 'obf-ws' })).body.data;

      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: editor.email, role: UserRole.EDITOR });

      const doc = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Doc' })).body.data;

      const restrictedParent = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Secret Parent' })).body.data;

      // Restrict parent with no ACL entry for editor
      mockDocuments.get(restrictedParent.id).isRestricted = true;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/move`)
        .set('Authorization', `Bearer ${editorToken}`)
        .send({
          targetParentId: restrictedParent.id,
        });

      expect(res.status).toBe(HttpStatus.NOT_FOUND);
      expect(res.body.message).toContain('父级页面不存在或已被删除');
    });

    it('22. Moving a non-restricted child out of a restricted ancestor requires boundary ACL management and keeps the restriction', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-restricted-move@test.com', UserRole.OWNER);
      const { token: editorToken, user: editor } = await registerAndLogin('editor-restricted-move@test.com');

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Restricted Move WS', slug: 'restricted-move-ws' })).body.data;

      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: editor.email, role: UserRole.EDITOR });

      const boundary = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Boundary' })).body.data;

      const child = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, parentId: boundary.id, title: 'Child' })).body.data;

      // Boundary is restricted with READ for editor; child grants EDIT directly.
      mockDocuments.get(boundary.id).isRestricted = true;
      mockAcls.set(`${boundary.id}_${editor.id}`, {
        docId: boundary.id,
        userId: editor.id,
        permission: 'READ',
      });
      mockAcls.set(`${child.id}_${editor.id}`, {
        docId: child.id,
        userId: editor.id,
        permission: 'EDIT',
      });

      const denied = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${child.id}/move`)
        .set('Authorization', `Bearer ${editorToken}`)
        .send({ targetParentId: null });

      expect(denied.status).toBe(HttpStatus.FORBIDDEN);
      expect(denied.body.message).toContain('受限');

      // The boundary creator (OWNER) can migrate the node out; the child must remain restricted.
      mockAcls.set(`${boundary.id}_${editor.id}`, {
        docId: boundary.id,
        userId: editor.id,
        permission: 'EDIT',
      });

      const allowed = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${child.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ targetParentId: null });

      expect(allowed.status).toBe(HttpStatus.OK);
      expect(allowed.body.data.isRestricted).toBe(true);
      expect(mockDocuments.get(child.id).isRestricted).toBe(true);
      expect(mockAcls.get(`${child.id}_${editor.id}`)?.permission).toBe('EDIT');
    });

    it('23. Moving an already restricted child out of an outer restricted boundary keeps its narrower ACL', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-nested-restricted@test.com', UserRole.OWNER);
      const { token: editorToken, user: editor } = await registerAndLogin('editor-nested-restricted@test.com');
      const { user: second } = await registerAndLogin('second-nested-restricted@test.com');

      const ws = (await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Nested Restricted WS', slug: 'nested-restricted-ws' })).body.data;

      for (const [email, role] of [
        [editor.email, UserRole.EDITOR],
        [second.email, UserRole.EDITOR],
      ] as const) {
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ws.id}/members`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ email, role });
      }

      const outer = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, title: 'Outer' })).body.data;
      const inner = (await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ workspaceId: ws.id, parentId: outer.id, title: 'Inner' })).body.data;

      mockDocuments.get(outer.id).isRestricted = true;
      mockAcls.set(`${outer.id}_${editor.id}`, {
        docId: outer.id, userId: editor.id, permission: 'READ',
      });
      mockAcls.set(`${outer.id}_${second.id}`, {
        docId: outer.id, userId: second.id, permission: 'READ',
      });

      mockDocuments.get(inner.id).isRestricted = true;
      mockAcls.set(`${inner.id}_${editor.id}`, {
        docId: inner.id, userId: editor.id, permission: 'READ',
      });

      const allowed = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${inner.id}/move`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ targetParentId: null });

      expect(allowed.status).toBe(HttpStatus.OK);
      expect(mockDocuments.get(inner.id).isRestricted).toBe(true);
      expect(mockAcls.get(`${inner.id}_${editor.id}`)?.permission).toBe('READ');
      expect(mockAcls.get(`${inner.id}_${second.id}`)).toBeUndefined();
    });

    it('24. LexoRankService.validateCycle works symmetrically for both (docId, path) and (path, docId)', () => {
      const lexoService = app.get(require('../../src/modules/tree/lexorank.service').LexoRankService);
      const docId = 'doc-123';
      const cyclicPath = '/parent-1/doc-123/child-456/';
      const safePath = '/parent-1/parent-2/';

      // (docId, path) ordering
      expect(() => lexoService.validateCycle(docId, cyclicPath)).toThrow();
      expect(() => lexoService.validateCycle(docId, safePath)).not.toThrow();

      // (path, docId) ordering
      expect(() => lexoService.validateCycle(cyclicPath, docId)).toThrow();
      expect(() => lexoService.validateCycle(safePath, docId)).not.toThrow();

      // same ID
      expect(() => lexoService.validateCycle(docId, docId)).toThrow();
    });
  });
});
