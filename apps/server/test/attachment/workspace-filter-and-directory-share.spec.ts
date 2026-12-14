import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AttachmentStatus, UserRole } from '@syncnote/shared';
import { Readable } from 'stream';
import { AttachmentController } from '../../src/modules/attachment/attachment.controller';
import { AttachmentService, classifyAttachmentMime } from '../../src/modules/attachment/attachment.service';
import { WorkspaceAttachmentQueryRequestDto } from '../../src/modules/attachment/dto/workspace-attachment-query.dto';
import { MinioService } from '../../src/modules/attachment/minio.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';

describe('Wave 2B S-KB-3: Workspace File Filters & Directory Share Compatibility', () => {
  let controller: AttachmentController;
  let service: AttachmentService;

  const attachments: any[] = [];
  const documents = new Map<string, any>();
  const members = new Map<string, any>();
  const shares = new Map<string, any>();
  const acls = new Map<string, any>();
  let lastAttachmentWhere: any = null;
  let lastAttachmentTake: number | undefined;
  let lastAttachmentSkip: number | undefined;

  const mockMinio = {
    getPresignedGetUrl: jest.fn(async (key: string) => `https://s3.local/${key}`),
    getObjectStream: jest.fn(async () => Readable.from(Buffer.from('hello-file'))),
  };

  function matchWhereCond(att: any, cond: any): boolean {
    if (!cond) return true;
    if (cond.OR) return cond.OR.some((c: any) => matchWhereCond(att, c));
    if (cond.AND) return cond.AND.every((c: any) => matchWhereCond(att, c));
    if (cond.NOT) return !matchWhereCond(att, cond.NOT);
    if ('docId' in cond && cond.docId === null) {
      return att.docId === null;
    }
    if (cond.document?.isDeleted !== undefined) {
      if (!att.docId) return false;
      const doc = documents.get(att.docId);
      return Boolean(doc && doc.isDeleted === cond.document.isDeleted);
    }
    if (cond.mimeType) {
      const mime = (att.mimeType || '').toLowerCase();
      if (cond.mimeType.startsWith) {
        return mime.startsWith(cond.mimeType.startsWith.toLowerCase());
      }
      if (cond.mimeType.contains) {
        return mime.includes(cond.mimeType.contains.toLowerCase());
      }
    }
    return true;
  }

  const mockPrisma: any = {
    workspaceMember: {
      findUnique: jest.fn(async ({ where }: any) => {
        const key = `${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`;
        return members.get(key) || null;
      }),
    },
    document: {
      findUnique: jest.fn(async ({ where }: any) => documents.get(where.id) || null),
      findMany: jest.fn(async ({ where }: any) => {
        let list = Array.from(documents.values());
        if (where?.id?.in) {
          const set = new Set(where.id.in);
          list = list.filter((d) => set.has(d.id));
        }
        if (where?.isRestricted !== undefined) {
          list = list.filter((d) => Boolean(d.isRestricted) === where.isRestricted);
        }
        return list;
      }),
    },
    documentAcl: {
      findMany: jest.fn(async ({ where }: any) => {
        let list = Array.from(acls.values());
        if (where?.docId?.in) {
          const set = new Set(where.docId.in);
          list = list.filter((a) => set.has(a.docId));
        }
        if (where?.userId) {
          list = list.filter((a) => a.userId === where.userId);
        }
        return list;
      }),
    },
    documentShare: {
      findUnique: jest.fn(async ({ where }: any) => shares.get(where.shareToken) || null),
    },
    attachment: {
      findUnique: jest.fn(async ({ where }: any) => {
        return attachments.find((a) => a.id === where.id) || null;
      }),
      findMany: jest.fn(async ({ where, take, skip, orderBy }: any) => {
        lastAttachmentWhere = where;
        lastAttachmentTake = take;
        lastAttachmentSkip = skip;

        let list = attachments.filter((a) => !a.removedAt);
        if (where.workspaceId) {
          list = list.filter((a) => a.workspaceId === where.workspaceId);
        }
        if (where.filename?.contains) {
          const q = where.filename.contains.toLowerCase();
          list = list.filter((a) => a.filename.toLowerCase().includes(q));
        }
        if (typeof where.docId === 'string') {
          list = list.filter((a) => a.docId === where.docId);
        } else if (where.docId === null) {
          list = list.filter((a) => a.docId === null);
        } else if (where.docId?.not === null) {
          list = list.filter((a) => a.docId !== null);
        }
        if (where.document?.isDeleted !== undefined) {
          list = list.filter((a) => {
            if (!a.docId) return false;
            const doc = documents.get(a.docId);
            return Boolean(doc && doc.isDeleted === where.document.isDeleted);
          });
        }
        if (where.createdBy) {
          list = list.filter((a) => a.createdBy === where.createdBy);
        }
        if (where.AND) {
          for (const cond of where.AND) {
            list = list.filter((a) => matchWhereCond(a, cond));
          }
        }
        if (orderBy) {
          list = [...list].sort((a, b) => {
            const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
            if (diff !== 0) return diff;
            return String(b.id).localeCompare(String(a.id));
          });
        }
        const start = skip ?? 0;
        const end = take ? start + take : undefined;
        return list.slice(start, end);
      }),
    },
  };

  beforeEach(async () => {
    attachments.length = 0;
    documents.clear();
    members.clear();
    shares.clear();
    acls.clear();
    lastAttachmentWhere = null;
    lastAttachmentTake = undefined;
    lastAttachmentSkip = undefined;

    members.set('ws-1_user-editor', {
      workspaceId: 'ws-1',
      userId: 'user-editor',
      role: UserRole.EDITOR,
    });

    documents.set('doc-root', {
      id: 'doc-root',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-root/',
      title: 'Root Guide',
      isDeleted: false,
      isRestricted: false,
    });
    documents.set('doc-child', {
      id: 'doc-child',
      workspaceId: 'ws-1',
      parentId: 'doc-root',
      treePath: '/doc-root/doc-child/',
      title: 'Child Page',
      isDeleted: false,
      isRestricted: false,
    });
    documents.set('doc-child-restricted', {
      id: 'doc-child-restricted',
      workspaceId: 'ws-1',
      parentId: 'doc-root',
      treePath: '/doc-root/doc-child-restricted/',
      title: 'Restricted Child',
      isDeleted: false,
      isRestricted: true,
    });
    documents.set('doc-deleted-parent', {
      id: 'doc-deleted-parent',
      workspaceId: 'ws-1',
      parentId: 'doc-root',
      treePath: '/doc-root/doc-deleted-parent/',
      title: 'Deleted Middle Folder',
      isDeleted: true,
      isRestricted: false,
    });
    documents.set('doc-grandchild-under-deleted', {
      id: 'doc-grandchild-under-deleted',
      workspaceId: 'ws-1',
      parentId: 'doc-deleted-parent',
      treePath: '/doc-root/doc-deleted-parent/doc-grandchild-under-deleted/',
      title: 'Grandchild',
      isDeleted: false,
      isRestricted: false,
    });

    attachments.push(
      {
        id: 'att-shared-img',
        workspaceId: 'ws-1',
        docId: null,
        filename: 'banner.png',
        fileKey: 'ws-1/banner.png',
        fileSize: 10n,
        mimeType: 'image/png',
        fileSha256: 'a'.repeat(64),
        status: AttachmentStatus.CONFIRMED,
        createdBy: 'user-editor',
        createdAt: new Date('2026-12-10T10:00:00Z'),
        document: null,
        creator: { username: 'Editor' },
      },
      {
        id: 'att-shared-sheet',
        workspaceId: 'ws-1',
        docId: null,
        filename: 'metrics.csv',
        fileKey: 'ws-1/metrics.csv',
        fileSize: 10n,
        mimeType: 'text/csv',
        fileSha256: 'b'.repeat(64),
        status: AttachmentStatus.CONFIRMED,
        createdBy: 'user-other',
        createdAt: new Date('2026-12-10T11:00:00Z'),
        document: null,
        creator: { username: 'Other' },
      },
      {
        id: 'att-doc-pdf',
        workspaceId: 'ws-1',
        docId: 'doc-child',
        filename: 'handbook.pdf',
        fileKey: 'ws-1/handbook.pdf',
        fileSize: 10n,
        mimeType: 'application/pdf',
        fileSha256: 'c'.repeat(64),
        status: AttachmentStatus.CONFIRMED,
        createdBy: 'user-editor',
        createdAt: new Date('2026-12-10T12:00:00Z'),
        document: { title: 'Child Page' },
        creator: { username: 'Editor' },
      },
      {
        id: 'att-doc-zip',
        workspaceId: 'ws-1',
        docId: 'doc-root',
        filename: 'bundle.zip',
        fileKey: 'ws-1/bundle.zip',
        fileSize: 10n,
        mimeType: 'application/zip',
        fileSha256: 'd'.repeat(64),
        status: AttachmentStatus.CONFIRMED,
        createdBy: 'user-other',
        createdAt: new Date('2026-12-10T13:00:00Z'),
        document: { title: 'Root Guide' },
        creator: { username: 'Other' },
      },
      {
        id: 'att-restricted-doc',
        workspaceId: 'ws-1',
        docId: 'doc-child-restricted',
        filename: 'secret.bin',
        fileKey: 'ws-1/secret.bin',
        fileSize: 10n,
        mimeType: 'application/octet-stream',
        fileSha256: 'e'.repeat(64),
        status: AttachmentStatus.CONFIRMED,
        createdBy: 'user-other',
        createdAt: new Date('2026-12-10T14:00:00Z'),
        document: { title: 'Restricted Child' },
        creator: { username: 'Other' },
      },
      {
        id: 'att-under-deleted',
        workspaceId: 'ws-1',
        docId: 'doc-grandchild-under-deleted',
        filename: 'orphan.txt',
        fileKey: 'ws-1/orphan.txt',
        fileSize: 10n,
        mimeType: 'text/plain',
        fileSha256: 'f'.repeat(64),
        status: AttachmentStatus.CONFIRMED,
        createdBy: 'user-editor',
        createdAt: new Date('2026-12-10T15:00:00Z'),
        document: { title: 'Grandchild' },
        creator: { username: 'Editor' },
      },
    );

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AttachmentController],
      providers: [
        AttachmentService,
        DocumentPermissionGuard,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: MinioService, useValue: mockMinio },
        {
          provide: ConfigService,
          useValue: { get: () => null },
        },
      ],
    }).compile();

    controller = module.get(AttachmentController);
    service = module.get(AttachmentService);
  });

  it('validates WorkspaceAttachmentQueryRequestDto query params', async () => {
    const dto = plainToInstance(WorkspaceAttachmentQueryRequestDto, {
      scope: 'shared',
      category: 'spreadsheet',
      uploaderId: 'user-editor',
      limit: '10',
      offset: '0',
    });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.limit).toBe(10);
    expect(dto.offset).toBe(0);
  });

  it('filters workspace attachments server-side by scope, category, uploaderId, and pagination before slicing', async () => {
    const sharedOnly = await controller.getWorkspaceAttachments(
      { id: 'user-editor' },
      'ws-1',
      { scope: 'shared' },
    );
    expect(lastAttachmentWhere.docId).toBeNull();
    expect(sharedOnly.map((a) => a.id)).toEqual([
      'att-shared-sheet',
      'att-shared-img',
    ]);

    const docOnly = await controller.getWorkspaceAttachments(
      { id: 'user-editor' },
      'ws-1',
      { scope: 'document' },
    );
    expect(lastAttachmentWhere.docId).toEqual({ not: null });
    expect(lastAttachmentWhere.document).toEqual({ isDeleted: false });
    // att-restricted-doc must NOT leak to unauthorized user-editor
    expect(docOnly.map((a) => a.id)).not.toContain('att-restricted-doc');
    expect(docOnly.map((a) => a.id)).toContain('att-doc-pdf');
    expect(docOnly.map((a) => a.id)).toContain('att-doc-zip');

    const spreadsheets = await controller.getWorkspaceAttachments(
      { id: 'user-editor' },
      'ws-1',
      { category: 'spreadsheet' },
    );
    expect(spreadsheets.map((a) => a.id)).toEqual(['att-shared-sheet']);

    const documentsOnly = await controller.getWorkspaceAttachments(
      { id: 'user-editor' },
      'ws-1',
      { category: 'document' },
    );
    // text/csv must be classified as spreadsheet, NOT document
    expect(documentsOnly.map((a) => a.id)).not.toContain('att-shared-sheet');
    expect(documentsOnly.map((a) => a.id)).toContain('att-doc-pdf');

    const images = await controller.getWorkspaceAttachments(
      { id: 'user-editor' },
      'ws-1',
      { category: 'image', uploaderId: 'user-editor', limit: 1, offset: 0 },
    );
    expect(lastAttachmentWhere.createdBy).toBe('user-editor');
    expect(lastAttachmentTake).toBe(50);
    expect(lastAttachmentSkip).toBe(0);
    expect(images.map((a) => a.id)).toEqual(['att-shared-img']);
  });

  it('S-KB-3: avoids short pages, offset drift, and restricted-count oracle across batched scans', async () => {
    documents.set('doc-soft-deleted', {
      id: 'doc-soft-deleted',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-soft-deleted/',
      title: 'Soft Deleted Doc',
      isDeleted: true,
      isRestricted: false,
    });

    // Add 55 newest restricted attachments + 1 soft-deleted attachment so page 1 must scan >1 batch
    for (let i = 0; i < 55; i++) {
      attachments.push({
        id: `att-newest-restricted-${String(i).padStart(2, '0')}`,
        workspaceId: 'ws-1',
        docId: 'doc-child-restricted',
        filename: `secret-${i}.pdf`,
        fileKey: `ws-1/secret-${i}.pdf`,
        fileSize: 10n,
        mimeType: 'application/pdf',
        fileSha256: String(i).padStart(64, '0'),
        status: AttachmentStatus.CONFIRMED,
        createdBy: 'user-other',
        createdAt: new Date(Date.UTC(2026, 11, 11, 12, i, 0)),
        document: { title: 'Restricted Child' },
        creator: { username: 'Other' },
      });
    }
    attachments.push({
      id: 'att-soft-deleted-doc',
      workspaceId: 'ws-1',
      docId: 'doc-soft-deleted',
      filename: 'deleted-doc-file.pdf',
      fileKey: 'ws-1/deleted-doc-file.pdf',
      fileSize: 10n,
      mimeType: 'application/pdf',
      fileSha256: '9'.repeat(64),
      status: AttachmentStatus.CONFIRMED,
      createdBy: 'user-editor',
      createdAt: new Date('2026-12-12T00:00:00Z'),
      document: { title: 'Soft Deleted Doc' },
      creator: { username: 'Editor' },
    });

    const page1 = await service.getWorkspaceAttachments('user-editor', 'ws-1', {
      limit: 2,
      offset: 0,
    });
    expect(page1).toHaveLength(2);
    expect(page1.map((a) => a.id)).toEqual(['att-under-deleted', 'att-doc-zip']);

    const page2 = await service.getWorkspaceAttachments('user-editor', 'ws-1', {
      limit: 2,
      offset: 2,
    });
    expect(page2).toHaveLength(2);
    expect(page2.map((a) => a.id)).toEqual(['att-doc-pdf', 'att-shared-sheet']);

    const page1Ids = new Set(page1.map((a) => a.id));
    for (const item of page2) {
      expect(page1Ids.has(item.id)).toBe(false);
    }
  });

  it('aligns MIME category classification for ppt/pptx, generic document, compressed archives, and other', async () => {
    expect(
      classifyAttachmentMime(
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ),
    ).toBe('document');
    expect(classifyAttachmentMime('application/vnd.ms-powerpoint')).toBe('document');
    expect(classifyAttachmentMime('application/x-custom-document')).toBe('document');
    expect(classifyAttachmentMime('application/x-rar-compressed')).toBe('archive');

    attachments.push(
      {
        id: 'att-pptx',
        workspaceId: 'ws-1',
        docId: null,
        filename: 'deck.pptx',
        fileKey: 'ws-1/deck.pptx',
        fileSize: 10n,
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        fileSha256: '1'.repeat(64),
        status: AttachmentStatus.CONFIRMED,
        createdBy: 'user-editor',
        createdAt: new Date('2026-12-10T16:00:00Z'),
        document: null,
        creator: { username: 'Editor' },
      },
      {
        id: 'att-ppt',
        workspaceId: 'ws-1',
        docId: null,
        filename: 'legacy.ppt',
        fileKey: 'ws-1/legacy.ppt',
        fileSize: 10n,
        mimeType: 'application/vnd.ms-powerpoint',
        fileSha256: '2'.repeat(64),
        status: AttachmentStatus.CONFIRMED,
        createdBy: 'user-editor',
        createdAt: new Date('2026-12-10T16:01:00Z'),
        document: null,
        creator: { username: 'Editor' },
      },
      {
        id: 'att-rar',
        workspaceId: 'ws-1',
        docId: null,
        filename: 'pkg.rar',
        fileKey: 'ws-1/pkg.rar',
        fileSize: 10n,
        mimeType: 'application/x-rar-compressed',
        fileSha256: '3'.repeat(64),
        status: AttachmentStatus.CONFIRMED,
        createdBy: 'user-editor',
        createdAt: new Date('2026-12-10T16:02:00Z'),
        document: null,
        creator: { username: 'Editor' },
      },
    );

    const docs = await controller.getWorkspaceAttachments(
      { id: 'user-editor' },
      'ws-1',
      { category: 'document' },
    );
    expect(docs.map((a) => a.id)).toContain('att-pptx');
    expect(docs.map((a) => a.id)).toContain('att-ppt');

    const archives = await controller.getWorkspaceAttachments(
      { id: 'user-editor' },
      'ws-1',
      { category: 'archive' },
    );
    expect(archives.map((a) => a.id)).toContain('att-rar');

    const others = await controller.getWorkspaceAttachments(
      { id: 'user-editor' },
      'ws-1',
      { category: 'other' },
    );
    expect(others.map((a) => a.id)).not.toContain('att-pptx');
    expect(others.map((a) => a.id)).not.toContain('att-ppt');
    expect(others.map((a) => a.id)).not.toContain('att-rar');
  });

  it('allows directory share guests (includeChildren=true) to list, get download URL, and stream child doc attachments', async () => {
    shares.set('tk-dir', {
      shareToken: 'tk-dir',
      docId: 'doc-root',
      workspaceId: 'ws-1',
      includeChildren: true,
      permission: 'READ',
      allowExport: true,
      disableCopy: false,
      expiresAt: null,
    });

    const sharePayload = {
      docId: 'doc-root',
      rootDocId: 'doc-root',
      includeChildren: true,
      workspaceId: 'ws-1',
      shareToken: 'tk-dir',
      permission: 'READ',
      allowExport: true,
    };

    const childAtts = await service.getAttachmentsByDoc(
      'guest_tk-dir',
      'doc-child',
      sharePayload,
    );
    expect(childAtts.map((a) => a.id)).toEqual(['att-doc-pdf']);

    const dl = await service.getDownloadUrl(
      'guest_tk-dir',
      'att-doc-pdf',
      sharePayload,
    );
    const ticket = new URL(`http://localhost${dl.downloadUrl}`).searchParams.get('ticket')!;
    const streamed = await service.streamContentByTicket('att-doc-pdf', ticket);
    expect(streamed.filename).toBe('handbook.pdf');
  });

  it('blocks directory share guests from restricted child docs, docs under deleted ancestors, single-doc share child access, workspace shared files, and revoked shares', async () => {
    shares.set('tk-dir', {
      shareToken: 'tk-dir',
      docId: 'doc-root',
      workspaceId: 'ws-1',
      includeChildren: true,
      permission: 'READ',
      allowExport: true,
      disableCopy: false,
      expiresAt: null,
    });
    shares.set('tk-single', {
      shareToken: 'tk-single',
      docId: 'doc-root',
      workspaceId: 'ws-1',
      includeChildren: false,
      permission: 'READ',
      allowExport: true,
      disableCopy: false,
      expiresAt: null,
    });

    const dirSharePayload = {
      docId: 'doc-root',
      rootDocId: 'doc-root',
      includeChildren: true,
      workspaceId: 'ws-1',
      shareToken: 'tk-dir',
      permission: 'READ',
      allowExport: true,
    };

    await expect(
      service.getDownloadUrl('guest_tk-dir', 'att-restricted-doc', dirSharePayload),
    ).rejects.toThrow(NotFoundException);

    await expect(
      service.getDownloadUrl('guest_tk-dir', 'att-under-deleted', dirSharePayload),
    ).rejects.toThrow(NotFoundException);

    await expect(
      service.getDownloadUrl('guest_tk-dir', 'att-shared-img', dirSharePayload),
    ).rejects.toThrow(ForbiddenException);

    const singleSharePayload = {
      docId: 'doc-root',
      rootDocId: 'doc-root',
      includeChildren: false,
      workspaceId: 'ws-1',
      shareToken: 'tk-single',
      permission: 'READ',
      allowExport: true,
    };

    await expect(
      service.getAttachmentsByDoc('guest_tk-single', 'doc-child', singleSharePayload),
    ).rejects.toThrow(NotFoundException);

    // Revoked share (documentShare.findUnique returns null) must fail closed
    shares.delete('tk-dir');
    await expect(
      service.getAttachmentsByDoc('guest_tk-dir', 'doc-child', dirSharePayload),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.getDownloadUrl('guest_tk-dir', 'att-doc-pdf', dirSharePayload),
    ).rejects.toThrow(NotFoundException);
  });
});
