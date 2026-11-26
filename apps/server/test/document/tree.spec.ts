import { HttpStatus, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { DocPermission, DocumentTreeNode, UserRole } from '@syncnote/shared';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TransformInterceptor, GlobalExceptionFilter } from '../../src/common';
import { AuthService } from '../../src/modules/auth/auth.service';

describe('Document Tree & Page Creation Module (Tree Path, LexoRank, Retrieval & Hierarchy)', () => {
  let app: INestApplication;
  let authService: AuthService;

  const mockUsers = new Map<string, any>();
  const mockWorkspaces = new Map<string, any>();
  const mockMembers = new Map<string, any>(); // key: `${workspaceId}_${userId}`
  const mockDocuments = new Map<string, any>(); // key: doc.id
  const mockVersions = new Map<string, any>(); // key: `${docId}_${versionNum}`
  const mockAcls = new Map<string, any>(); // key: `${docId}_${userId}`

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
        const newMember = {
          id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          workspaceId: data.workspaceId,
          userId: data.userId,
          role: data.role || UserRole.EDITOR,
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
              if (rule.createdAt) {
                const tA = new Date(a.createdAt).getTime();
                const tB = new Date(b.createdAt).getTime();
                const comp = rule.createdAt === 'desc' ? tB - tA : tA - tB;
                if (comp !== 0) return comp;
              }
            }
            return 0;
          });
        }
        return docs[0] ? { ...docs[0] } : null;
      }),
      findMany: jest.fn(async ({ where, select, orderBy }: any) => {
        let docs = Array.from(mockDocuments.values());
        if (where) {
          if (where.workspaceId !== undefined) {
            docs = docs.filter((d) => d.workspaceId === where.workspaceId);
          }
          if (where.isDeleted !== undefined) {
            docs = docs.filter((d) => d.isDeleted === where.isDeleted);
          }
          if (where.id?.in) {
            const idSet = new Set(where.id.in);
            docs = docs.filter((d) => idSet.has(d.id));
          }
          if (where.isRestricted !== undefined) {
            docs = docs.filter((d) => d.isRestricted === where.isRestricted);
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
              if (rule.createdAt) {
                const tA = new Date(a.createdAt).getTime();
                const tB = new Date(b.createdAt).getTime();
                const comp = rule.createdAt === 'desc' ? tB - tA : tA - tB;
                if (comp !== 0) return comp;
              }
            }
            return 0;
          });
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
      findMany: jest.fn(async ({ where }: any) => {
        let vers = Array.from(mockVersions.values());
        if (where?.docId) {
          vers = vers.filter((v) => v.docId === where.docId);
        }
        return vers.map((v) => ({ ...v }));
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
        if (where) {
          if (where.userId !== undefined) {
            acls = acls.filter((a) => a.userId === where.userId);
          }
          if (where.docId?.in) {
            const idSet = new Set(where.docId.in);
            acls = acls.filter((a) => idSet.has(a.docId));
          }
        }
        return acls.map((a) => ({ ...a }));
      }),
      create: jest.fn(async ({ data }: any) => {
        const acl = {
          id: `acl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          docId: data.docId,
          userId: data.userId,
          permission: data.permission || 'READ',
          createdAt: new Date(),
        };
        mockAcls.set(`${acl.docId}_${acl.userId}`, acl);
        return { ...acl };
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

  // 辅助函数：创建测试用户并获取其 JWT Access Token
  async function createTestUser(email: string, username = 'testuser'): Promise<{ id: string; token: string }> {
    const user = await mockPrismaService.user.create({
      data: {
        email,
        username,
        passwordHash: 'hash-password',
      },
    });
    const tokens = await authService.generateTokens({
      id: user.id,
      email: user.email,
      username: user.username,
    });
    return { id: user.id, token: tokens.accessToken };
  }

  // 辅助函数：创建测试工作空间并添加成员
  async function createTestWorkspace(ownerId: string, name = 'My Workspace', slug = 'my-ws'): Promise<any> {
    const ws = await mockPrismaService.workspace.create({
      data: {
        name,
        slug,
        ownerId,
      },
    });
    await mockPrismaService.workspaceMember.create({
      data: {
        workspaceId: ws.id,
        userId: ownerId,
        role: UserRole.OWNER,
      },
    });
    return ws;
  }

  describe('1. Document Creation (POST /api/v1/documents)', () => {
    it('1.1 should create a root document with default rank h00000 and treePath /${id}/', async () => {
      const owner = await createTestUser('owner@test.com', 'owner');
      const ws = await createTestWorkspace(owner.id);

      const res = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          workspaceId: ws.id,
          title: 'Root Doc 1',
        })
        .expect(HttpStatus.CREATED);

      expect(res.body.code).toBe(0);
      const doc = res.body.data;
      expect(doc.id).toBeDefined();
      expect(doc.workspaceId).toBe(ws.id);
      expect(doc.parentId).toBeNull();
      expect(doc.title).toBe('Root Doc 1');
      expect(doc.treePath).toBe(`/${doc.id}/`);
      expect(doc.rank).toBe('h00000');
      expect(doc.currentVersion).toBe(1);
      expect(doc.contentAst).toEqual({ type: 'doc', content: [] });
      expect(doc.contentMd).toBe('');
      expect(doc.effectivePermission).toBe(DocPermission.OWNER);

      // 验证版本表中已生成初始快照 V1
      const versionKey = `${doc.id}_1`;
      const version = mockVersions.get(versionKey);
      expect(version).toBeDefined();
      expect(version.versionNum).toBe(1);
      expect(version.title).toBe('Root Doc 1');
      expect(version.changeNote).toBe('Initial document creation');
      expect(version.authorId).toBe(owner.id);
    });

    it('1.2 should create a child document with inherited treePath /${parentId}/${childId}/', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      // 先建父文档
      const parentRes = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          workspaceId: ws.id,
          title: 'Parent Page',
        })
        .expect(HttpStatus.CREATED);
      const parent = parentRes.body.data;

      // 在父文档下建子文档
      const childRes = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          workspaceId: ws.id,
          parentId: parent.id,
          title: 'Child Page 1',
        })
        .expect(HttpStatus.CREATED);

      const child = childRes.body.data;
      expect(child.parentId).toBe(parent.id);
      expect(child.treePath).toBe(`/${parent.id}/${child.id}/`);
      expect(child.rank).toBe('h00000'); // 作为第一个子节点，默认 rank 为 h00000
    });

    it('1.3 should automatically append siblings with monotonically increasing LexoRank', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      // 创建兄弟 1
      const res1 = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ workspaceId: ws.id, title: 'Sibling 1' });
      const doc1 = res1.body.data;

      // 创建兄弟 2
      const res2 = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ workspaceId: ws.id, title: 'Sibling 2' });
      const doc2 = res2.body.data;

      // 创建兄弟 3
      const res3 = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ workspaceId: ws.id, title: 'Sibling 3' });
      const doc3 = res3.body.data;

      expect(doc1.rank < doc2.rank).toBe(true);
      expect(doc2.rank < doc3.rank).toBe(true);
    });

    it('1.4 should default to "无标题" when title is omitted or empty', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      const res = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          workspaceId: ws.id,
        })
        .expect(HttpStatus.CREATED);

      expect(res.body.data.title).toBe('无标题');
    });

    it('1.5 should reject creation from non-workspace member with 403 Forbidden', async () => {
      const owner = await createTestUser('owner@test.com');
      const outsider = await createTestUser('outsider@test.com');
      const ws = await createTestWorkspace(owner.id);

      const res = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${outsider.token}`)
        .send({
          workspaceId: ws.id,
          title: 'Illegal Doc',
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.message).toContain('您不是该工作空间的成员');
    });

    it('1.6 should reject creation from VIEWER role with 403 Forbidden', async () => {
      const owner = await createTestUser('owner@test.com');
      const viewer = await createTestUser('viewer@test.com');
      const ws = await createTestWorkspace(owner.id);

      await mockPrismaService.workspaceMember.create({
        data: {
          workspaceId: ws.id,
          userId: viewer.id,
          role: UserRole.VIEWER,
        },
      });

      const res = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${viewer.token}`)
        .send({
          workspaceId: ws.id,
          title: 'Viewer Attempt',
        })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.message).toContain('只读成员无权创建文档');
    });

    it('1.7 should reject creation if parentId does not exist (404 Not Found)', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      const res = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          workspaceId: ws.id,
          parentId: 'non-existent-parent-id',
          title: 'Orphan Attempt',
        })
        .expect(HttpStatus.NOT_FOUND);

      expect(res.body.message).toContain('父级页面不存在或已被删除');
    });

    it('1.8 should reject creation if parentId belongs to another workspace (400 Bad Request)', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws1 = await createTestWorkspace(owner.id, 'WS1', 'ws1');
      const ws2 = await createTestWorkspace(owner.id, 'WS2', 'ws2');

      const parentInWs1 = await mockPrismaService.document.create({
        data: {
          workspaceId: ws1.id,
          treePath: '/doc1/',
          rank: 'h00000',
          title: 'Parent in WS1',
          createdBy: owner.id,
        },
      });

      const res = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          workspaceId: ws2.id,
          parentId: parentInWs1.id,
          title: 'Cross WS Child',
        })
        .expect(HttpStatus.BAD_REQUEST);

      expect(res.body.message).toContain('父页面不属于该工作空间');
    });

    it('1.9 should reject non-object initialAst with 400 Bad Request', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          workspaceId: ws.id,
          title: 'Invalid Ast Page',
          initialAst: 'string-not-an-object',
        })
        .expect(HttpStatus.BAD_REQUEST);
    });
  });

  describe('2. Workspace Document Tree Retrieval (GET /api/v1/workspaces/:wsId/tree)', () => {
    it('2.1 should assemble multi-level nested tree JSON in rank ASC order', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      // 建立两级树形结构：
      // - Root A (rank: 'h00000')
      //   - Child A1 (rank: 'h00000')
      //   - Child A2 (rank: 'h00000i')
      // - Root B (rank: 'h00000i')
      const rootA = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          parentId: null,
          treePath: '/rootA/',
          rank: 'h00000',
          title: 'Root A',
          createdBy: owner.id,
        },
      });

      const childA1 = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          parentId: rootA.id,
          treePath: `/rootA/${rootA.id}/childA1/`,
          rank: 'h00000',
          title: 'Child A1',
          createdBy: owner.id,
        },
      });

      const childA2 = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          parentId: rootA.id,
          treePath: `/rootA/${rootA.id}/childA2/`,
          rank: 'h00000i',
          title: 'Child A2',
          createdBy: owner.id,
        },
      });

      const rootB = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          parentId: null,
          treePath: '/rootB/',
          rank: 'h00000i',
          title: 'Root B',
          createdBy: owner.id,
        },
      });

      const res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/tree`)
        .set('Authorization', `Bearer ${owner.token}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      const tree: DocumentTreeNode[] = res.body.data;
      expect(tree).toHaveLength(2);

      // Root A 及其子节点
      expect(tree[0].id).toBe(rootA.id);
      expect(tree[0].title).toBe('Root A');
      expect(tree[0].children).toHaveLength(2);
      expect(tree[0].children![0].id).toBe(childA1.id);
      expect(tree[0].children![1].id).toBe(childA2.id);

      // Root B 无子节点
      expect(tree[1].id).toBe(rootB.id);
      expect(tree[1].title).toBe('Root B');
      expect(tree[1].children).toEqual([]);
    });

    it('2.2 should exclude soft-deleted documents from the tree', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      const activeDoc = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          treePath: '/active/',
          rank: 'h00000',
          title: 'Active Doc',
          isDeleted: false,
          createdBy: owner.id,
        },
      });

      await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          treePath: '/deleted/',
          rank: 'h00000i',
          title: 'Deleted Doc',
          isDeleted: true,
          createdBy: owner.id,
        },
      });

      const res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/tree`)
        .set('Authorization', `Bearer ${owner.token}`)
        .expect(HttpStatus.OK);

      const tree: DocumentTreeNode[] = res.body.data;
      expect(tree).toHaveLength(1);
      expect(tree[0].id).toBe(activeDoc.id);
    });

    it('2.3 should enforce ACL isolation: unprivileged members cannot see restricted subtree', async () => {
      const owner = await createTestUser('owner@test.com');
      const editor = await createTestUser('editor@test.com');
      const ws = await createTestWorkspace(owner.id);

      await mockPrismaService.workspaceMember.create({
        data: {
          workspaceId: ws.id,
          userId: editor.id,
          role: UserRole.EDITOR,
        },
      });

      // 公开根页面
      const publicDoc = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          treePath: '/pub/',
          rank: 'h00000',
          title: 'Public Doc',
          isRestricted: false,
          createdBy: owner.id,
        },
      });

      // 绝密独立受限页面 (无 editor 的 ACL)
      const secretDoc = await mockPrismaService.document.create({
        data: {
          id: 'secret-root-doc',
          workspaceId: ws.id,
          treePath: '/secret-root-doc/',
          rank: 'h00000i',
          title: 'Secret Doc',
          isRestricted: true,
          createdBy: owner.id,
        },
      });

      // 挂在受限页面下的子页面
      await mockPrismaService.document.create({
        data: {
          id: 'secret-child-doc',
          workspaceId: ws.id,
          parentId: secretDoc.id,
          treePath: `/${secretDoc.id}/secret-child-doc/`,
          rank: 'h00000',
          title: 'Secret Sub Doc',
          isRestricted: false,
          createdBy: owner.id,
        },
      });

      // Editor 请求目录树：只能看到公开页面，受限页面及其子树被完全阻断剔除
      const editorRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/tree`)
        .set('Authorization', `Bearer ${editor.token}`)
        .expect(HttpStatus.OK);

      expect(editorRes.body.data).toHaveLength(1);
      expect(editorRes.body.data[0].id).toBe(publicDoc.id);

      // Owner 越权无条件可见：可以看到全部节点
      const ownerRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/tree`)
        .set('Authorization', `Bearer ${owner.token}`)
        .expect(HttpStatus.OK);

      expect(ownerRes.body.data).toHaveLength(2);
    });

    it('2.4 DoD Performance: should assemble a 100-node multi-level nested tree in less than 300ms', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      // 模拟生成 100 个具有多层嵌套深度的节点
      const rootCount = 10;
      const childrenPerRoot = 9; // 总计 10 + 90 = 100 节点

      for (let r = 0; r < rootCount; r++) {
        const rootRank = `r${r.toString().padStart(4, '0')}`;
        const rootDoc = await mockPrismaService.document.create({
          data: {
            workspaceId: ws.id,
            parentId: null,
            treePath: `/r-${r}/`,
            rank: rootRank,
            title: `Root Section ${r}`,
            createdBy: owner.id,
          },
        });

        for (let c = 0; c < childrenPerRoot; c++) {
          const childRank = `c${c.toString().padStart(4, '0')}`;
          await mockPrismaService.document.create({
            data: {
              workspaceId: ws.id,
              parentId: rootDoc.id,
              treePath: `/r-${r}/${rootDoc.id}/c-${c}/`,
              rank: childRank,
              title: `Child Section ${r}-${c}`,
              createdBy: owner.id,
            },
          });
        }
      }

      const start = Date.now();
      const res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/tree`)
        .set('Authorization', `Bearer ${owner.token}`)
        .expect(HttpStatus.OK);
      const durationMs = Date.now() - start;

      expect(durationMs).toBeLessThan(300);
      const tree: DocumentTreeNode[] = res.body.data;
      expect(tree).toHaveLength(rootCount);
      for (const rootNode of tree) {
        expect(rootNode.children).toHaveLength(childrenPerRoot);
      }
    });

    it('2.5 should reject non-workspace member with 403 Forbidden', async () => {
      const owner = await createTestUser('owner@test.com');
      const stranger = await createTestUser('stranger@test.com');
      const ws = await createTestWorkspace(owner.id);

      await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/tree`)
        .set('Authorization', `Bearer ${stranger.token}`)
        .expect(HttpStatus.FORBIDDEN);
    });

    it('2.6 should return 404 Not Found for non-existent workspace', async () => {
      const owner = await createTestUser('owner@test.com');

      await request(app.getHttpServer())
        .get('/api/v1/workspaces/ws-not-found/tree')
        .set('Authorization', `Bearer ${owner.token}`)
        .expect(HttpStatus.NOT_FOUND);
    });
  });

  describe('3. Single Document Retrieval (GET /api/v1/documents/:docId)', () => {
    it('3.1 should return document details with contentAst, contentMd, and effectivePermission', async () => {
      const owner = await createTestUser('owner@test.com');
      const editor = await createTestUser('editor@test.com');
      const ws = await createTestWorkspace(owner.id);

      await mockPrismaService.workspaceMember.create({
        data: {
          workspaceId: ws.id,
          userId: editor.id,
          role: UserRole.EDITOR,
        },
      });

      const doc = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          treePath: '/doc1/',
          rank: 'h00000',
          title: 'Detailed Doc',
          contentAst: { type: 'doc', content: [{ type: 'paragraph' }] },
          contentMd: '# Hello World',
          createdBy: owner.id,
        },
      });

      const res = await request(app.getHttpServer())
        .get(`/api/v1/documents/${doc.id}`)
        .set('Authorization', `Bearer ${editor.token}`)
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      const detail = res.body.data;
      expect(detail.id).toBe(doc.id);
      expect(detail.title).toBe('Detailed Doc');
      expect(detail.contentAst).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
      expect(detail.contentMd).toBe('# Hello World');
      expect(detail.effectivePermission).toBe(DocPermission.EDIT);
    });

    it('3.2 should return 404 for deleted or non-existent document', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      const deletedDoc = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          treePath: '/del/',
          rank: 'h00000',
          title: 'Deleted Doc',
          isDeleted: true,
          createdBy: owner.id,
        },
      });

      await request(app.getHttpServer())
        .get(`/api/v1/documents/${deletedDoc.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .expect(HttpStatus.NOT_FOUND);

      await request(app.getHttpServer())
        .get('/api/v1/documents/fake-doc-id')
        .set('Authorization', `Bearer ${owner.token}`)
        .expect(HttpStatus.NOT_FOUND);
    });

    it('3.3 should return 404 Not Found if user is blocked by ACL on restricted document (fuzzy anti-sniffing)', async () => {
      const owner = await createTestUser('owner@test.com');
      const editor = await createTestUser('editor@test.com');
      const ws = await createTestWorkspace(owner.id);

      await mockPrismaService.workspaceMember.create({
        data: {
          workspaceId: ws.id,
          userId: editor.id,
          role: UserRole.EDITOR,
        },
      });

      const secretDoc = await mockPrismaService.document.create({
        data: {
          id: 'secret-page-single',
          workspaceId: ws.id,
          treePath: '/secret-page-single/',
          rank: 'h00000',
          title: 'Secret Page',
          isRestricted: true,
          createdBy: owner.id,
        },
      });

      // 未授权直接读取受限文档：统一模糊返回 404 Not Found，杜绝 ID 嗅探
      await request(app.getHttpServer())
        .get(`/api/v1/documents/${secretDoc.id}`)
        .set('Authorization', `Bearer ${editor.token}`)
        .expect(HttpStatus.NOT_FOUND);

      // 未授权尝试修改受限文档标题：同样返回 404 Not Found
      await request(app.getHttpServer())
        .patch(`/api/v1/documents/${secretDoc.id}/title`)
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ title: 'Sniff Title' })
        .expect(HttpStatus.NOT_FOUND);

      // 未授权尝试在受限文档下创建子页面：同样返回 404 Not Found
      await request(app.getHttpServer())
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${editor.token}`)
        .send({
          workspaceId: ws.id,
          parentId: secretDoc.id,
          title: 'Illegal Child',
        })
        .expect(HttpStatus.NOT_FOUND);

      // 授权 READ 后可正常访问，并返回对应白名单权限
      await mockPrismaService.documentAcl.create({
        data: {
          docId: secretDoc.id,
          userId: editor.id,
          permission: 'READ',
        },
      });

      const authorizedRes = await request(app.getHttpServer())
        .get(`/api/v1/documents/${secretDoc.id}`)
        .set('Authorization', `Bearer ${editor.token}`)
        .expect(HttpStatus.OK);

      expect(authorizedRes.body.data.effectivePermission).toBe(DocPermission.READ);

      // 覆盖测试 ACL 为 ADMIN 权限
      const key = `${secretDoc.id}_${editor.id}`;
      mockAcls.set(key, { docId: secretDoc.id, userId: editor.id, permission: 'ADMIN' });

      const adminRes = await request(app.getHttpServer())
        .get(`/api/v1/documents/${secretDoc.id}`)
        .set('Authorization', `Bearer ${editor.token}`)
        .expect(HttpStatus.OK);

      expect(adminRes.body.data.effectivePermission).toBe(DocPermission.ADMIN);
    });
  });

  describe('4. Update Document Title (PATCH /api/v1/documents/:docId/title)', () => {
    it('4.1 should successfully update document title', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      const doc = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          treePath: '/doc1/',
          rank: 'h00000',
          title: 'Old Title',
          createdBy: owner.id,
        },
      });

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/title`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          title: 'Brand New Title',
        })
        .expect(HttpStatus.OK);

      expect(res.body.code).toBe(0);
      expect(res.body.data.title).toBe('Brand New Title');

      const saved = mockDocuments.get(doc.id);
      expect(saved.title).toBe('Brand New Title');
    });

    it('4.2 should reject empty or whitespace title with 400 Bad Request', async () => {
      const owner = await createTestUser('owner@test.com');
      const ws = await createTestWorkspace(owner.id);

      const doc = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          treePath: '/doc1/',
          rank: 'h00000',
          title: 'Old Title',
          createdBy: owner.id,
        },
      });

      await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/title`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ title: '' })
        .expect(HttpStatus.BAD_REQUEST);

      await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/title`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ title: '   ' })
        .expect(HttpStatus.BAD_REQUEST);
    });

    it('4.3 should reject title update from VIEWER role with 403 Forbidden', async () => {
      const owner = await createTestUser('owner@test.com');
      const viewer = await createTestUser('viewer@test.com');
      const ws = await createTestWorkspace(owner.id);

      await mockPrismaService.workspaceMember.create({
        data: {
          workspaceId: ws.id,
          userId: viewer.id,
          role: UserRole.VIEWER,
        },
      });

      const doc = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          treePath: '/doc1/',
          rank: 'h00000',
          title: 'Original Title',
          createdBy: owner.id,
        },
      });

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${doc.id}/title`)
        .set('Authorization', `Bearer ${viewer.token}`)
        .send({ title: 'Viewer Attempt' })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.message).toContain('只读权限无法修改文档标题');
    });

    it('4.4 should reject title update if document is locked by another user with 403 Forbidden', async () => {
      const owner = await createTestUser('owner@test.com');
      const editor = await createTestUser('editor@test.com');
      const ws = await createTestWorkspace(owner.id);

      await mockPrismaService.workspaceMember.create({
        data: {
          workspaceId: ws.id,
          userId: editor.id,
          role: UserRole.EDITOR,
        },
      });

      const lockedDoc = await mockPrismaService.document.create({
        data: {
          workspaceId: ws.id,
          treePath: '/doc1/',
          rank: 'h00000',
          title: 'Locked Doc',
          isLocked: true,
          lockedBy: owner.id, // 被 owner 锁定
          createdBy: owner.id,
        },
      });

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${lockedDoc.id}/title`)
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ title: 'Editor Hack' })
        .expect(HttpStatus.FORBIDDEN);

      expect(res.body.message).toContain('定稿锁定');

      // 定稿治理锁对加锁人本人同样正交拦截，解锁后才可修改
      await request(app.getHttpServer())
        .patch(`/api/v1/documents/${lockedDoc.id}/title`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ title: 'Owner Blocked While Frozen' })
        .expect(HttpStatus.FORBIDDEN);
    });
  });
});
