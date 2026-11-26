import { HttpStatus, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { DocPermission, UserRole } from '@syncnote/shared';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TransformInterceptor, GlobalExceptionFilter } from '../../src/common';

describe('Tag, Favorite, and Trash Modules (API-20~34)', () => {
  let app: INestApplication;

  const mockUsers = new Map<string, any>();
  const mockWorkspaces = new Map<string, any>();
  const mockMembers = new Map<string, any>(); // key: `${workspaceId}_${userId}`
  const mockDocuments = new Map<string, any>(); // key: doc.id
  const mockAttachments = new Map<string, any>(); // key: attachment.id
  const mockVersions = new Map<string, any>();
  const mockAcls = new Map<string, any>();
  const mockTags = new Map<string, any>(); // key: tag.id
  const mockRelDocumentTags = new Map<string, any>(); // key: `${docId}_${tagId}`
  const mockUserFavorites = new Map<string, any>(); // key: favorite.id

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
              if (rule.createdAt) {
                const comp =
                  rule.createdAt === 'desc'
                    ? b.createdAt.getTime() - a.createdAt.getTime()
                    : a.createdAt.getTime() - b.createdAt.getTime();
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
        if (orderBy) {
          const rules = Array.isArray(orderBy) ? orderBy : [orderBy];
          docs.sort((a, b) => {
            for (const rule of rules) {
              if (rule.updatedAt) {
                const comp =
                  rule.updatedAt === 'desc'
                    ? b.updatedAt.getTime() - a.updatedAt.getTime()
                    : a.updatedAt.getTime() - b.updatedAt.getTime();
                if (comp !== 0) return comp;
              }
              if (rule.createdAt) {
                const comp =
                  rule.createdAt === 'desc'
                    ? b.createdAt.getTime() - a.createdAt.getTime()
                    : a.createdAt.getTime() - b.createdAt.getTime();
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
          title: data.title || '无标题',
          contentAst: data.contentAst || { type: 'doc', content: [] },
          contentMd: data.contentMd || '',
          currentVersion: data.currentVersion || 1,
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
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const doc of mockDocuments.values()) {
          let match = true;
          if (where.workspaceId !== undefined && doc.workspaceId !== where.workspaceId) match = false;
          if (where.isDeleted !== undefined && doc.isDeleted !== where.isDeleted) match = false;
          if (where.id && where.id.not !== undefined && doc.id === where.id.not) match = false;
          if (where.treePath && where.treePath.startsWith && !doc.treePath.startsWith(where.treePath.startsWith)) {
            match = false;
          }
          if (match) {
            Object.assign(doc, data, { updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        let count = 0;
        for (const [id, doc] of Array.from(mockDocuments.entries())) {
          let match = true;
          if (where.workspaceId !== undefined && doc.workspaceId !== where.workspaceId) match = false;
          if (where.isDeleted !== undefined && doc.isDeleted !== where.isDeleted) match = false;
          if (where.id?.in && !where.id.in.includes(id)) match = false;
          if (where.treePath && where.treePath.startsWith && !doc.treePath.startsWith(where.treePath.startsWith)) {
            match = false;
          }
          if (match) {
            mockDocuments.delete(id);
            count++;
          }
        }
        return { count };
      }),
    },
    attachment: {
      findMany: jest.fn(async ({ where }: any) => {
        return Array.from(mockAttachments.values()).filter((attachment) => {
          if (where.docId?.in && !where.docId.in.includes(attachment.docId)) return false;
          if (where.fileKey?.in && !where.fileKey.in.includes(attachment.fileKey)) return false;
          return true;
        });
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        let count = 0;
        for (const [id, attachment] of Array.from(mockAttachments.entries())) {
          if (where.id?.in?.includes(id) || where.docId?.in?.includes(attachment.docId)) {
            mockAttachments.delete(id);
            count++;
          }
        }
        return { count };
      }),
      count: jest.fn(async ({ where }: any) => {
        return Array.from(mockAttachments.values()).filter(
          (attachment) => attachment.fileKey === where.fileKey,
        ).length;
      }),
    },
    documentVersion: {
      create: jest.fn(async ({ data }: any) => {
        const v = {
          id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          ...data,
          createdAt: new Date(),
        };
        mockVersions.set(`${v.docId}_${v.versionNum}`, v);
        return { ...v };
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
    },
    tag: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id) {
          const t = mockTags.get(where.id);
          return t ? { ...t } : null;
        }
        if (where.workspaceId_name) {
          for (const t of mockTags.values()) {
            if (
              t.workspaceId === where.workspaceId_name.workspaceId &&
              t.name === where.workspaceId_name.name
            ) {
              return { ...t };
            }
          }
          return null;
        }
        return null;
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        for (const t of mockTags.values()) {
          let match = true;
          if (where.workspaceId && t.workspaceId !== where.workspaceId) match = false;
          if (where.name && t.name !== where.name) match = false;
          if (where.id && where.id.not && t.id === where.id.not) match = false;
          if (match) return { ...t };
        }
        return null;
      }),
      findMany: jest.fn(async ({ where }: any) => {
        let tags = Array.from(mockTags.values());
        if (where?.workspaceId) {
          tags = tags.filter((t) => t.workspaceId === where.workspaceId);
        }
        return tags.map((t) => ({ ...t }));
      }),
      create: jest.fn(async ({ data }: any) => {
        const newTag = {
          id: `tag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          workspaceId: data.workspaceId,
          name: data.name,
          color: data.color || '#108ee9',
          createdAt: new Date(),
        };
        mockTags.set(newTag.id, newTag);
        return { ...newTag };
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const tag = mockTags.get(where.id);
        if (!tag) return null;
        const updated = {
          ...tag,
          ...data,
        };
        mockTags.set(where.id, updated);
        return { ...updated };
      }),
      delete: jest.fn(async ({ where }: any) => {
        const tag = mockTags.get(where.id);
        if (tag) {
          mockTags.delete(where.id);
          for (const [key, rel] of Array.from(mockRelDocumentTags.entries())) {
            if (rel.tagId === where.id) {
              mockRelDocumentTags.delete(key);
            }
          }
        }
        return tag ? { ...tag } : null;
      }),
    },
    relDocumentTag: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.docId_tagId) {
          const key = `${where.docId_tagId.docId}_${where.docId_tagId.tagId}`;
          const rel = mockRelDocumentTags.get(key);
          return rel ? { ...rel } : null;
        }
        return null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const rel = {
          docId: data.docId,
          tagId: data.tagId,
          createdAt: new Date(),
        };
        const key = `${rel.docId}_${rel.tagId}`;
        mockRelDocumentTags.set(key, rel);
        return { ...rel };
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        let count = 0;
        for (const [key, rel] of Array.from(mockRelDocumentTags.entries())) {
          let match = true;
          if (where.docId && rel.docId !== where.docId) match = false;
          if (where.tagId && rel.tagId !== where.tagId) match = false;
          if (match) {
            mockRelDocumentTags.delete(key);
            count++;
          }
        }
        return { count };
      }),
    },
    userFavorite: {
      findUnique: jest.fn(async ({ where, include }: any) => {
        let fav: any = null;
        if (where.id) {
          fav = mockUserFavorites.get(where.id);
        } else if (where.userId_docId) {
          for (const f of mockUserFavorites.values()) {
            if (f.userId === where.userId_docId.userId && f.docId === where.userId_docId.docId) {
              fav = f;
              break;
            }
          }
        }
        if (!fav) return null;
        const res = { ...fav };
        if (include?.document) {
          const d = mockDocuments.get(fav.docId);
          res.document = d ? { id: d.id, title: d.title } : null;
        }
        return res;
      }),
      findFirst: jest.fn(async ({ where, orderBy }: any) => {
        let favs = Array.from(mockUserFavorites.values());
        if (where) {
          if (where.userId) favs = favs.filter((f) => f.userId === where.userId);
          if (where.workspaceId) favs = favs.filter((f) => f.workspaceId === where.workspaceId);
        }
        if (orderBy) {
          const rules = Array.isArray(orderBy) ? orderBy : [orderBy];
          favs.sort((a, b) => {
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
        return favs[0] ? { ...favs[0] } : null;
      }),
      findMany: jest.fn(async ({ where, include, orderBy }: any) => {
        let favs = Array.from(mockUserFavorites.values());
        if (where) {
          if (where.userId) favs = favs.filter((f) => f.userId === where.userId);
          if (where.workspaceId) favs = favs.filter((f) => f.workspaceId === where.workspaceId);
          if (where.document?.isDeleted !== undefined) {
            favs = favs.filter((f) => {
              const doc = mockDocuments.get(f.docId);
              return doc && doc.isDeleted === where.document.isDeleted;
            });
          }
        }
        if (orderBy?.rank) {
          favs.sort((a, b) => (orderBy.rank === 'desc' ? (a.rank < b.rank ? 1 : -1) : (a.rank > b.rank ? 1 : -1)));
        }
        return favs.map((f) => {
          const item: any = { ...f };
          if (include?.document) {
            const d = mockDocuments.get(f.docId);
            item.document = d ? { id: d.id, title: d.title } : null;
          }
          return item;
        });
      }),
      create: jest.fn(async ({ data, include }: any) => {
        const newFav = {
          id: `fav-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userId: data.userId,
          workspaceId: data.workspaceId,
          docId: data.docId,
          rank: data.rank,
          createdAt: new Date(),
        };
        mockUserFavorites.set(newFav.id, newFav);
        const res: any = { ...newFav };
        if (include?.document) {
          const d = mockDocuments.get(newFav.docId);
          res.document = d ? { id: d.id, title: d.title } : null;
        }
        return res;
      }),
      update: jest.fn(async ({ where, data, include }: any) => {
        const fav = mockUserFavorites.get(where.id);
        if (!fav) return null;
        const updated = {
          ...fav,
          ...data,
        };
        mockUserFavorites.set(where.id, updated);
        const res: any = { ...updated };
        if (include?.document) {
          const d = mockDocuments.get(updated.docId);
          res.document = d ? { id: d.id, title: d.title } : null;
        }
        return res;
      }),
      delete: jest.fn(async ({ where }: any) => {
        const fav = mockUserFavorites.get(where.id);
        if (fav) {
          mockUserFavorites.delete(where.id);
        }
        return fav ? { ...fav } : null;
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
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    mockUsers.clear();
    mockWorkspaces.clear();
    mockMembers.clear();
    mockDocuments.clear();
    mockAttachments.clear();
    mockVersions.clear();
    mockAcls.clear();
    mockTags.clear();
    mockRelDocumentTags.clear();
    mockUserFavorites.clear();
  });

  async function registerAndLogin(email: string) {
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

  describe('Recycle Bin & Trash Module (API-20 ~ API-24)', () => {
    it('API-20: Soft delete document and its entire subtree', async () => {
      const { token: ownerToken, user: owner } = await registerAndLogin('owner-trash1@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Trash WS', slug: 'trash-ws-1' });
      const wsId = wsRes.body.data.id;

      // Create Root Doc and Child Doc
      const rootDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Parent Page' })
      ).body.data;

      const childDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, parentId: rootDoc.id, title: 'Child Page' })
      ).body.data;

      // Delete Parent Page
      const delRes = await request(app.getHttpServer())
        .delete(`/api/v1/documents/${rootDoc.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(delRes.status).toBe(HttpStatus.OK);
      expect(delRes.body.data.success).toBe(true);

      // Verify both parent and child are marked isDeleted = true
      expect(mockDocuments.get(rootDoc.id).isDeleted).toBe(true);
      expect(mockDocuments.get(childDoc.id).isDeleted).toBe(true);
    });

    it('API-20: Refuses deletion with 403 if document or subtree is locked by another user', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-lock@test.com');
      const { token: userToken, user: otherUser } = await registerAndLogin('other-lock@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Lock WS', slug: 'lock-ws-1' });
      const wsId = wsRes.body.data.id;

      // Add otherUser as EDITOR
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsId}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: otherUser.email, role: UserRole.EDITOR });

      const rootDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Parent' })
      ).body.data;

      const childDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, parentId: rootDoc.id, title: 'Child' })
      ).body.data;

      // Lock childDoc by otherUser
      const childInMock = mockDocuments.get(childDoc.id);
      childInMock.isLocked = true;
      childInMock.lockedBy = otherUser.id;

      // Owner tries to delete rootDoc -> Should be rejected with 403 Forbidden
      const delRes = await request(app.getHttpServer())
        .delete(`/api/v1/documents/${rootDoc.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(delRes.status).toBe(HttpStatus.FORBIDDEN);
      expect(mockDocuments.get(rootDoc.id).isDeleted).toBe(false);
    });

    it('API-21: List trash documents in workspace ordered by updatedAt desc', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-listtrash@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Trash WS 2', slug: 'trash-ws-2' });
      const wsId = wsRes.body.data.id;

      const docA = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Doc A' })
      ).body.data;

      const docB = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Doc B' })
      ).body.data;

      // Soft delete docA
      await request(app.getHttpServer())
        .delete(`/api/v1/documents/${docA.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      const trashRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsId}/trash`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(trashRes.status).toBe(HttpStatus.OK);
      expect(Array.isArray(trashRes.body.data)).toBe(true);
      expect(trashRes.body.data.length).toBe(1);
      expect(trashRes.body.data[0].id).toBe(docA.id);
      expect(trashRes.body.data[0].title).toBe('Doc A');
    });

    it('API-22: Normal restore when parent document is active', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-restore-normal@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Restore WS 1', slug: 'restore-ws-1' });
      const wsId = wsRes.body.data.id;

      const parentDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Parent Page' })
      ).body.data;

      const childDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, parentId: parentDoc.id, title: 'Child Page' })
      ).body.data;

      // Delete only childDoc
      await request(app.getHttpServer())
        .delete(`/api/v1/documents/${childDoc.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(mockDocuments.get(childDoc.id).isDeleted).toBe(true);

      // Restore childDoc
      const restoreRes = await request(app.getHttpServer())
        .post(`/api/v1/documents/${childDoc.id}/restore`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(restoreRes.status).toBe(HttpStatus.CREATED);
      expect(restoreRes.body.data.isDeleted).toBe(false);
      expect(restoreRes.body.data.parentId).toBe(parentDoc.id);
      expect(restoreRes.body.data.treePath).toBe(`/${parentDoc.id}/${childDoc.id}/`);
    });

    it('API-22: Orphan Safe-Rescue when parent is still in trash', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-orphan-1@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Orphan WS 1', slug: 'orphan-ws-1' });
      const wsId = wsRes.body.data.id;

      // Create Parent, Child, and Grandchild
      const parentDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Parent' })
      ).body.data;

      const childDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, parentId: parentDoc.id, title: 'Child' })
      ).body.data;

      const grandChildDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, parentId: childDoc.id, title: 'GrandChild' })
      ).body.data;

      // Delete Parent (cascades soft delete to child and grandChild)
      await request(app.getHttpServer())
        .delete(`/api/v1/documents/${parentDoc.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(mockDocuments.get(parentDoc.id).isDeleted).toBe(true);
      expect(mockDocuments.get(childDoc.id).isDeleted).toBe(true);
      expect(mockDocuments.get(grandChildDoc.id).isDeleted).toBe(true);

      // Now restore Child while Parent is STILL in trash
      const restoreRes = await request(app.getHttpServer())
        .post(`/api/v1/documents/${childDoc.id}/restore`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(restoreRes.status).toBe(HttpStatus.CREATED);
      const restored = restoreRes.body.data;

      // Orphan Safe-Rescue checks:
      // 1. parentId reset to null
      expect(restored.parentId).toBeNull();
      // 2. treePath reset to root format /childDoc.id/
      expect(restored.treePath).toBe(`/${childDoc.id}/`);
      expect(restored.isDeleted).toBe(false);

      // 3. Subtree descendant (grandChild) treePath updated and restored
      const updatedGrandChild = mockDocuments.get(grandChildDoc.id);
      expect(updatedGrandChild.isDeleted).toBe(false);
      expect(updatedGrandChild.treePath).toBe(`/${childDoc.id}/${grandChildDoc.id}/`);
    });

    it('API-22: Orphan Safe-Rescue when parent was physically deleted', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-orphan-2@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Orphan WS 2', slug: 'orphan-ws-2' });
      const wsId = wsRes.body.data.id;

      const parentDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Parent 2' })
      ).body.data;

      const childDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, parentId: parentDoc.id, title: 'Child 2' })
      ).body.data;

      // Soft delete childDoc
      await request(app.getHttpServer())
        .delete(`/api/v1/documents/${childDoc.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      // Physically delete parentDoc from DB
      mockDocuments.delete(parentDoc.id);

      // Restore childDoc
      const restoreRes = await request(app.getHttpServer())
        .post(`/api/v1/documents/${childDoc.id}/restore`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(restoreRes.status).toBe(HttpStatus.CREATED);
      expect(restoreRes.body.data.parentId).toBeNull();
      expect(restoreRes.body.data.treePath).toBe(`/${childDoc.id}/`);
      expect(restoreRes.body.data.isDeleted).toBe(false);
    });

    it('API-23: Physical purge of single document tree (Admin/Owner only)', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-purge@test.com');
      const { token: editorToken, user: editorUser } = await registerAndLogin('editor-purge@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Purge WS', slug: 'purge-ws-1' });
      const wsId = wsRes.body.data.id;

      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsId}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: editorUser.email, role: UserRole.EDITOR });

      const rootDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Doc To Purge' })
      ).body.data;

      const childDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, parentId: rootDoc.id, title: 'Child To Purge' })
      ).body.data;
      const liveDoc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Live shared attachment reference' })
      ).body.data;

      mockAttachments.set('purged-root-attachment', {
        id: 'purged-root-attachment', docId: rootDoc.id, fileKey: 'shared-object',
      });
      mockAttachments.set('purged-child-attachment', {
        id: 'purged-child-attachment', docId: childDoc.id, fileKey: 'shared-object',
      });
      mockAttachments.set('live-shared-attachment', {
        id: 'live-shared-attachment', docId: liveDoc.id, fileKey: 'shared-object',
      });

      // Editor attempts purge -> 403 Forbidden
      const editorPurgeRes = await request(app.getHttpServer())
        .delete(`/api/v1/documents/${rootDoc.id}/purge`)
        .set('Authorization', `Bearer ${editorToken}`);

      expect(editorPurgeRes.status).toBe(HttpStatus.FORBIDDEN);

      // Owner purges rootDoc -> 200 OK
      const ownerPurgeRes = await request(app.getHttpServer())
        .delete(`/api/v1/documents/${rootDoc.id}/purge`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(ownerPurgeRes.status).toBe(HttpStatus.OK);
      expect(ownerPurgeRes.body.data.success).toBe(true);

      // Both physically removed
      expect(mockDocuments.has(rootDoc.id)).toBe(false);
      expect(mockDocuments.has(childDoc.id)).toBe(false);
      expect(mockAttachments.has('purged-root-attachment')).toBe(false);
      expect(mockAttachments.has('purged-child-attachment')).toBe(false);
      expect(mockAttachments.has('live-shared-attachment')).toBe(true);
    });

    it('API-24: Admin one-click empty trash', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-emptytrash@test.com');
      const { token: editorToken, user: editorUser } = await registerAndLogin('editor-emptytrash@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Empty Trash WS', slug: 'empty-trash-ws' });
      const wsId = wsRes.body.data.id;

      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsId}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: editorUser.email, role: UserRole.EDITOR });

      const docA = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Doc A' })
      ).body.data;

      const docB = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Doc B' })
      ).body.data;
      const docC = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Live shared attachment reference' })
      ).body.data;

      // Soft delete docA
      await request(app.getHttpServer())
        .delete(`/api/v1/documents/${docA.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      mockAttachments.set('trash-attachment', {
        id: 'trash-attachment', docId: docA.id, fileKey: 'shared-object',
      });
      mockAttachments.set('live-shared-attachment', {
        id: 'live-shared-attachment', docId: docC.id, fileKey: 'shared-object',
      });

      // Editor attempts empty trash -> 403 Forbidden
      const editorRes = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${wsId}/trash`)
        .set('Authorization', `Bearer ${editorToken}`);
      expect(editorRes.status).toBe(HttpStatus.FORBIDDEN);

      // Owner empties trash -> 200 OK
      const ownerRes = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${wsId}/trash`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(ownerRes.status).toBe(HttpStatus.OK);
      expect(ownerRes.body.data.success).toBe(true);
      expect(ownerRes.body.data.count).toBe(1);

      // Doc A physically deleted, Doc B still active
      expect(mockDocuments.has(docA.id)).toBe(false);
      expect(mockDocuments.has(docB.id)).toBe(true);
      expect(mockAttachments.has('trash-attachment')).toBe(false);
      expect(mockAttachments.has('live-shared-attachment')).toBe(true);
    });
  });

  describe('Tag Module (API-25 ~ API-30)', () => {
    it('API-25, 26, 27, 28: Tag CRUD operations and name conflict handling', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-tag@test.com');
      const { token: viewerToken, user: viewerUser } = await registerAndLogin('viewer-tag@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Tag WS', slug: 'tag-ws-1' });
      const wsId = wsRes.body.data.id;

      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsId}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: viewerUser.email, role: UserRole.VIEWER });

      // 1. Create Tag (API-26)
      const createRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsId}/tags`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Frontend', color: '#ff5500' });

      expect(createRes.status).toBe(HttpStatus.CREATED);
      expect(createRes.body.data.name).toBe('Frontend');
      expect(createRes.body.data.color).toBe('#ff5500');
      const tagId = createRes.body.data.id;

      // 2. Duplicate Tag Name -> 409 Conflict (API-26)
      const dupRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsId}/tags`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Frontend' });

      expect(dupRes.status).toBe(HttpStatus.CONFLICT);

      // 3. Viewer attempts to create tag -> 403 Forbidden
      const viewerCreateRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsId}/tags`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .send({ name: 'Backend' });

      expect(viewerCreateRes.status).toBe(HttpStatus.FORBIDDEN);

      // 4. Get workspace tags (API-25)
      const listRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsId}/tags`)
        .set('Authorization', `Bearer ${viewerToken}`);

      expect(listRes.status).toBe(HttpStatus.OK);
      expect(listRes.body.data.length).toBe(1);
      expect(listRes.body.data[0].id).toBe(tagId);

      // 5. Update Tag (API-27)
      const updateRes = await request(app.getHttpServer())
        .patch(`/api/v1/tags/${tagId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'UI / UX', color: '#00cc66' });

      expect(updateRes.status).toBe(HttpStatus.OK);
      expect(updateRes.body.data.name).toBe('UI / UX');
      expect(updateRes.body.data.color).toBe('#00cc66');

      // 6. Delete Tag (API-28)
      const delRes = await request(app.getHttpServer())
        .delete(`/api/v1/tags/${tagId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(delRes.status).toBe(HttpStatus.OK);
      expect(delRes.body.data.success).toBe(true);
      expect(mockTags.has(tagId)).toBe(false);
    });

    it('API-29, 30: Document Tag binding and unbinding', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-tagbind@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Tag Bind WS', slug: 'tag-bind-ws' });
      const wsId = wsRes.body.data.id;

      const doc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Tagged Doc' })
      ).body.data;

      const tag = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${wsId}/tags`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ name: 'Architecture' })
      ).body.data;

      // 1. Attach Tag (API-29)
      const attachRes = await request(app.getHttpServer())
        .post(`/api/v1/documents/${doc.id}/tags`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ tagId: tag.id });

      expect(attachRes.status).toBe(HttpStatus.CREATED);
      expect(attachRes.body.data.success).toBe(true);
      expect(mockRelDocumentTags.has(`${doc.id}_${tag.id}`)).toBe(true);

      // 2. Detach Tag (API-30)
      const detachRes = await request(app.getHttpServer())
        .delete(`/api/v1/documents/${doc.id}/tags/${tag.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(detachRes.status).toBe(HttpStatus.OK);
      expect(detachRes.body.data.success).toBe(true);
      expect(mockRelDocumentTags.has(`${doc.id}_${tag.id}`)).toBe(false);
    });
  });

  describe('Favorite Module (API-31 ~ API-34)', () => {
    it('API-31, 32, 33, 34: Add favorite, anti-duplicate check, drag reorder, and remove', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-fav@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Fav WS', slug: 'fav-ws-1' });
      const wsId = wsRes.body.data.id;

      const docA = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Document Alpha' })
      ).body.data;

      const docB = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Document Beta' })
      ).body.data;

      const docC = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Document Gamma' })
      ).body.data;

      // 1. Add Favorites (API-32)
      const favARes = await request(app.getHttpServer())
        .post(`/api/v1/documents/${docA.id}/favorite`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(favARes.status).toBe(HttpStatus.CREATED);
      const favA = favARes.body.data;
      expect(favA.docId).toBe(docA.id);

      const favBRes = await request(app.getHttpServer())
        .post(`/api/v1/documents/${docB.id}/favorite`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(favBRes.status).toBe(HttpStatus.CREATED);
      const favB = favBRes.body.data;

      const favCRes = await request(app.getHttpServer())
        .post(`/api/v1/documents/${docC.id}/favorite`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(favCRes.status).toBe(HttpStatus.CREATED);
      const favC = favCRes.body.data;

      // LexoRank order check: favA.rank < favB.rank < favC.rank
      expect(favA.rank < favB.rank).toBe(true);
      expect(favB.rank < favC.rank).toBe(true);

      // 2. Anti-duplicate check -> 409 Conflict (API-32)
      const dupFavRes = await request(app.getHttpServer())
        .post(`/api/v1/documents/${docA.id}/favorite`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(dupFavRes.status).toBe(HttpStatus.CONFLICT);

      // 3. Get favorites list (API-31)
      const listRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsId}/favorites`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(listRes.status).toBe(HttpStatus.OK);
      expect(listRes.body.data.length).toBe(3);
      expect(listRes.body.data[0].id).toBe(favA.id);
      expect(listRes.body.data[1].id).toBe(favB.id);
      expect(listRes.body.data[2].id).toBe(favC.id);

      // 4. Drag Reorder (API-34): Move favC to between favA and favB
      const reorderRes = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${wsId}/favorites/reorder`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          favoriteId: favC.id,
          prevRank: favA.rank,
          nextRank: favB.rank,
        });

      expect(reorderRes.status).toBe(HttpStatus.OK);
      const newFavCRank = reorderRes.body.data.rank;
      expect(favA.rank < newFavCRank).toBe(true);
      expect(newFavCRank < favB.rank).toBe(true);

      // Verify new list order: favA, favC, favB
      const listAfterReorder = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsId}/favorites`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(listAfterReorder.body.data.map((f: any) => f.id)).toEqual([favA.id, favC.id, favB.id]);

      // 5. Remove Favorite (API-33)
      const removeRes = await request(app.getHttpServer())
        .delete(`/api/v1/documents/${docA.id}/favorite`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(removeRes.status).toBe(HttpStatus.OK);
      expect(removeRes.body.data.success).toBe(true);

      const listAfterRemove = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsId}/favorites`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(listAfterRemove.body.data.length).toBe(2);
      expect(listAfterRemove.body.data.map((f: any) => f.id)).toEqual([favC.id, favB.id]);
    });

    it('Edge Cases: Evicted user and invalid rank bounds in favorite reordering', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-edge-fav@test.com');
      const { token: evictedToken, user: evictedUser } = await registerAndLogin('evicted-fav@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Fav Edge WS', slug: 'fav-edge-ws' });
      const wsId = wsRes.body.data.id;

      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsId}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: evictedUser.email, role: UserRole.EDITOR });

      const doc = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Edge Doc' })
      ).body.data;

      // Evicted user favorites the document
      const favRes = await request(app.getHttpServer())
        .post(`/api/v1/documents/${doc.id}/favorite`)
        .set('Authorization', `Bearer ${evictedToken}`);
      expect(favRes.status).toBe(HttpStatus.CREATED);
      const favId = favRes.body.data.id;

      // Test invalid rank: prevRank >= nextRank -> 400 Bad Request
      const badRankRes = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${wsId}/favorites/reorder`)
        .set('Authorization', `Bearer ${evictedToken}`)
        .send({
          favoriteId: favId,
          prevRank: 'z00000',
          nextRank: 'a00000',
        });
      expect(badRankRes.status).toBe(HttpStatus.BAD_REQUEST);

      // Now evict member
      mockMembers.delete(`${wsId}_${evictedUser.id}`);

      // Attempt reorder -> 403 Forbidden
      const evictedReorderRes = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${wsId}/favorites/reorder`)
        .set('Authorization', `Bearer ${evictedToken}`)
        .send({
          favoriteId: favId,
        });
      expect(evictedReorderRes.status).toBe(HttpStatus.FORBIDDEN);
    });

    it('Edge Cases: Lock with null locker and TreePath prefix collision protection', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-edge-trash@test.com');

      const wsRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Trash Edge WS', slug: 'trash-edge-ws' });
      const wsId = wsRes.body.data.id;

      // Create two documents whose IDs could collide as substrings e.g., 'doc1' and 'doc10'
      const doc1 = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Doc 1' })
      ).body.data;

      const doc10 = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: wsId, title: 'Doc 10' })
      ).body.data;

      // Manually set treePath to simulate doc1 and doc10 with trailing slashes
      mockDocuments.get(doc1.id).treePath = `/doc1/`;
      mockDocuments.get(doc10.id).treePath = `/doc10/`;

      // Soft delete doc1
      const delDoc1 = await request(app.getHttpServer())
        .delete(`/api/v1/documents/${doc1.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(delDoc1.status).toBe(HttpStatus.OK);

      // Doc1 is deleted, doc10 MUST NOT be deleted (prefix collision prevention)
      expect(mockDocuments.get(doc1.id).isDeleted).toBe(true);
      expect(mockDocuments.get(doc10.id).isDeleted).toBe(false);

      // Edge case: doc has isLocked = true, but lockedBy = null
      mockDocuments.get(doc10.id).isLocked = true;
      mockDocuments.get(doc10.id).lockedBy = null;

      // Soft delete should be rejected with 403 Forbidden
      const lockedDel = await request(app.getHttpServer())
        .delete(`/api/v1/documents/${doc10.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(lockedDel.status).toBe(HttpStatus.FORBIDDEN);
    });

    it('Edge Cases: Cross-workspace tag attachment rejection', async () => {
      const { token: ownerToken } = await registerAndLogin('owner-tag-cross@test.com');

      const ws1 = (
        await request(app.getHttpServer())
          .post('/api/v1/workspaces')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ name: 'WS 1', slug: 'ws-cross-1' })
      ).body.data;

      const ws2 = (
        await request(app.getHttpServer())
          .post('/api/v1/workspaces')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ name: 'WS 2', slug: 'ws-cross-2' })
      ).body.data;

      const docInWs1 = (
        await request(app.getHttpServer())
          .post('/api/v1/documents')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ workspaceId: ws1.id, title: 'Doc In WS 1' })
      ).body.data;

      const tagInWs2 = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ws2.id}/tags`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ name: 'Tag WS 2' })
      ).body.data;

      // Try attaching tag from WS 2 to doc in WS 1 -> 400 Bad Request
      const attachCrossRes = await request(app.getHttpServer())
        .post(`/api/v1/documents/${docInWs1.id}/tags`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ tagId: tagInWs2.id });

      expect(attachCrossRes.status).toBe(HttpStatus.BAD_REQUEST);
    });
  });
});
