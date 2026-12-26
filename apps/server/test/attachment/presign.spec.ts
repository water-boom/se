import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { PassThrough, Readable } from 'stream';
import {
  AttachmentDto,
  AuditAction,
  DocPermission,
  PresignUploadDto,
  UserRole,
} from '@syncnote/shared';
import { AttachmentService } from '../../src/modules/attachment/attachment.service';
import { AttachmentController } from '../../src/modules/attachment/attachment.controller';
import { MinioService } from '../../src/modules/attachment/minio.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';

describe('Task-21: MinIO S3 Presigned Upload, SHA-256 Deduplication & Attachment Management', () => {
  let attachmentService: AttachmentService;
  let attachmentController: AttachmentController;
  let minioService: MinioService;
  let permissionGuard: DocumentPermissionGuard;

  // In-memory test databases
  const attachmentDb = new Map<string, any>();
  const documentDb = new Map<string, any>();
  const versionDb: Array<{ docId: string; contentMd?: string; contentAst?: unknown }> = [];
  const workspaceMemberDb = new Map<string, any>();
  const shareDb = new Map<string, any>();
  const auditLogDb: any[] = [];
  const redisStore = new Map<string, { value: string; expireAt?: number }>();
  const s3Storage = new Set<string>();
  const s3Buffers = new Map<string, Buffer>();

  let mockPrisma: any;
  let mockRedis: any;
  let mockMinio: any;

  beforeEach(async () => {
    attachmentDb.clear();
    documentDb.clear();
    versionDb.length = 0;
    workspaceMemberDb.clear();
    shareDb.clear();
    auditLogDb.length = 0;
    redisStore.clear();
    s3Storage.clear();
    s3Buffers.clear();

    // Seed mock documents
    documentDb.set('doc-1', {
      id: 'doc-1',
      workspaceId: 'ws-1',
      title: '架构设计规范文档',
      isDeleted: false,
      isRestricted: false,
      treePath: '/doc-1/',
    });

    documentDb.set('doc-deleted', {
      id: 'doc-deleted',
      workspaceId: 'ws-1',
      title: '已废弃文档',
      isDeleted: true,
      isRestricted: false,
      treePath: '/doc-deleted/',
    });

    documentDb.set('doc-restricted', {
      id: 'doc-restricted',
      workspaceId: 'ws-1',
      title: '商业机密文档',
      isDeleted: false,
      isRestricted: true,
      treePath: '/doc-restricted/',
    });

    // Seed workspace members
    workspaceMemberDb.set('ws-1_user-editor', {
      workspaceId: 'ws-1',
      userId: 'user-editor',
      role: UserRole.EDITOR,
    });
    workspaceMemberDb.set('ws-1_user-viewer', {
      workspaceId: 'ws-1',
      userId: 'user-viewer',
      role: UserRole.VIEWER,
    });
    workspaceMemberDb.set('ws-1_user-admin', {
      workspaceId: 'ws-1',
      userId: 'user-admin',
      role: UserRole.ADMIN,
    });
    workspaceMemberDb.set('ws-2_user-other-ws', {
      workspaceId: 'ws-2',
      userId: 'user-other-ws',
      role: UserRole.EDITOR,
    });

    // Mock Redis
    mockRedis = {
      get: jest.fn(async (key: string) => {
        const item = redisStore.get(key);
        if (!item) return null;
        if (item.expireAt && item.expireAt <= Date.now()) {
          redisStore.delete(key);
          return null;
        }
        return item.value;
      }),
      set: jest.fn(async (key: string, val: string, mode?: string, duration?: number) => {
        const ttl = mode === 'EX' ? (duration || 60) : undefined;
        redisStore.set(key, {
          value: val,
          expireAt: ttl ? Date.now() + ttl * 1000 : undefined,
        });
        return 'OK';
      }),
      del: jest.fn(async (key: string) => {
        redisStore.delete(key);
        return 1;
      }),
    };

    // Mock Prisma
    let transactionTail = Promise.resolve();
    mockPrisma = {
      $transaction: jest.fn(async (callback: (tx: any) => Promise<any>) => {
        const result = transactionTail.then(() => callback(mockPrisma));
        transactionTail = result.then(() => undefined, () => undefined);
        return result;
      }),
      $queryRaw: jest.fn(async (strings: TemplateStringsArray, ...values: any[]) => {
        const sql = strings.join(' ');
        if (sql.includes('FOR UPDATE')) {
          const workspace = await mockPrisma.workspace.findUnique({ where: { id: values[0] } });
          return workspace ? [{ quotaBytes: workspace.storageQuotaBytes }] : [];
        }
        if (sql.includes('"document_version"')) {
          const content = [
            ...[...documentDb.values()].filter((doc) => doc.workspaceId === values[0]),
            ...versionDb.filter((version) => documentDb.get(version.docId)?.workspaceId === values[0]),
          ];
          const tokens: string[] = values[2].values;
          const referenced = content.some((item) => tokens.some((needle, index) =>
            index % 2 === 0
              ? item.contentMd?.includes(needle)
              : JSON.stringify(item.contentAst ?? {}).includes(needle),
          ));
          return [{ referenced }];
        }
        throw new Error('Unexpected query in attachment test');
      }),
      document: {
        findUnique: jest.fn(async ({ where }: any) => {
          return documentDb.get(where.id) || null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          const list: any[] = [];
          for (const d of documentDb.values()) {
            let match = true;
            if (where.id && where.id.in && !where.id.in.includes(d.id)) match = false;
            if (where.isRestricted !== undefined && d.isRestricted !== where.isRestricted) match = false;
            if (match) list.push(d);
          }
          return list;
        }),
      },
      documentShare: {
        findUnique: jest.fn(async ({ where }: any) => {
          return shareDb.get(where.shareToken) || null;
        }),
      },
      workspaceMember: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.workspaceId_userId) {
            const key = `${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`;
            return workspaceMemberDb.get(key) || null;
          }
          return null;
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          for (const m of workspaceMemberDb.values()) {
            if (m.userId === where.userId) return m;
          }
          return null;
        }),
      },
      attachment: {
        create: jest.fn(async ({ data }: any) => {
          const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const record = {
            id,
            ...data,
            createdAt: new Date(),
          };
          attachmentDb.set(id, record);
          return record;
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          return attachmentDb.get(where.id) || null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          const list: any[] = [];
          for (const att of attachmentDb.values()) {
            let match = true;
            if (where.workspaceId && att.workspaceId !== where.workspaceId) match = false;
            if (where.fileKey && att.fileKey !== where.fileKey) match = false;
            if (where.fileSha256 && att.fileSha256 !== where.fileSha256) match = false;
            if (where.fileSize && att.fileSize !== where.fileSize) match = false;
            if (where.removedAt === null && att.removedAt) match = false;
            if (where.removedAt?.not === null && !att.removedAt) match = false;
            if (where.docId !== undefined && att.docId !== where.docId) match = false;
            if (match) list.push(att);
          }
          return list;
        }),
        count: jest.fn(async ({ where }: any) => {
          let count = 0;
          for (const att of attachmentDb.values()) {
            let match = true;
            if (where.workspaceId && att.workspaceId !== where.workspaceId) match = false;
            if (where.fileKey && att.fileKey !== where.fileKey) match = false;
            if (where.removedAt === null && att.removedAt) match = false;
            if (where.OR && Array.isArray(where.OR)) {
              const orMatch = where.OR.some((clause: any) =>
                (clause.fileKey && att.fileKey === clause.fileKey) ||
                clause.fileSha256?.in?.includes(att.fileSha256),
              );
              if (!orMatch) match = false;
            }
            if (where.id && where.id.not && att.id === where.id.not) match = false;
            if (match) count++;
          }
          return count;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const att = attachmentDb.get(where.id);
          if (att && !att.removedAt) {
            attachmentDb.set(att.id, { ...att, ...data });
            return { count: 1 };
          }
          return { count: 0 };
        }),
        deleteMany: jest.fn(async ({ where }: any) => {
          let count = 0;
          for (const id of where.id.in) {
            if (attachmentDb.get(id)?.removedAt) {
              attachmentDb.delete(id);
              count++;
            }
          }
          return { count };
        }),
      },
      workspace: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id === 'ws-quota-small') {
            return { id: 'ws-quota-small', storageQuotaBytes: BigInt(10 * 1024) };
          }
          return { id: where.id, storageQuotaBytes: BigInt(1024 * 1024 * 1024) };
        }),
      },
      auditLog: {
        create: jest.fn(async ({ data }: any) => {
          const log = { id: `log-${Date.now()}`, ...data, createdAt: new Date() };
          auditLogDb.push(log);
          return log;
        }),
      },
      documentAcl: {
        findUnique: jest.fn(async () => null),
      },
    };

    // Mock MinIO Service
    mockMinio = {
      getPresignedPutUrl: jest.fn(async (fileKey: string, expirySeconds: number = 600) => {
        return `http://localhost:9000/syncnote-assets/${fileKey}?X-Amz-Expires=${expirySeconds}&uploadSignature=mock`;
      }),
      getPresignedGetUrl: jest.fn(async (fileKey: string, expirySeconds: number = 600) => {
        return `http://localhost:9000/syncnote-assets/${fileKey}?X-Amz-Expires=${expirySeconds}&downloadSignature=mock`;
      }),
      putObjectStream: jest.fn(async (fileKey: string, stream: Readable) => {
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        s3Buffers.set(fileKey, Buffer.concat(chunks));
        s3Storage.add(fileKey);
      }),
      getObjectStream: jest.fn(async (fileKey: string, offset?: number, length?: number) => {
        const buf = s3Buffers.get(fileKey);
        if (!buf) throw new Error('NoSuchKey');
        const start = offset ?? 0;
        const end = length !== undefined ? start + length : buf.length;
        return Readable.from(buf.subarray(start, end));
      }),
      deleteObject: jest.fn(async (fileKey: string) => {
        s3Storage.delete(fileKey);
        s3Buffers.delete(fileKey);
        return true;
      }),
      statObject: jest.fn(async (fileKey: string) => {
        if (s3Storage.has(fileKey)) {
          const att = [...attachmentDb.values()].find((a: any) => a.fileKey === fileKey);
          return { size: Number(att?.fileSize || 1024), lastModified: new Date() };
        }
        return null;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AttachmentController],
      providers: [
        AttachmentService,
        DocumentPermissionGuard,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => {
              if (key === 'STORAGE_DELIVERY_MODE') return 'presigned';
              if (key === 'MINIO_ENDPOINT') return 'localhost';
              if (key === 'MINIO_PORT') return '9000';
              if (key === 'MINIO_BUCKET') return 'syncnote-assets';
              return null;
            },
          },
        },
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        { provide: MinioService, useValue: mockMinio },
      ],
    }).compile();

    attachmentService = module.get<AttachmentService>(AttachmentService);
    attachmentController = module.get<AttachmentController>(AttachmentController);
    minioService = module.get<MinioService>(MinioService);
    permissionGuard = module.get<DocumentPermissionGuard>(DocumentPermissionGuard);
  });

  describe('1. File Size Hard Constraint (<= 100MB)', () => {
    it('rejects uploads exceeding 100MB with 400 Bad Request', async () => {
      const oversizedDto: PresignUploadDto = {
        filename: 'heavy-dataset.zip',
        fileSize: 100 * 1024 * 1024 + 1, // 100MB + 1 byte
        mimeType: 'application/zip',
        fileSha256: 'abc123sha256hash',
        docId: 'doc-1',
      };

      await expect(
        attachmentService.presignUpload('user-editor', oversizedDto),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects invalid or non-positive file sizes', async () => {
      const zeroSizeDto: PresignUploadDto = {
        filename: 'empty.txt',
        fileSize: 0,
        mimeType: 'text/plain',
        fileSha256: 'emptyhash',
        docId: 'doc-1',
      };

      await expect(
        attachmentService.presignUpload('user-editor', zeroSizeDto),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects non-integer, NaN, or non-number file sizes with 400 Bad Request', async () => {
      await expect(
        attachmentService.presignUpload('user-editor', {
          filename: 'test.bin',
          fileSize: NaN as any,
          mimeType: 'text/plain',
          fileSha256: 'validhash123',
          docId: 'doc-1',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        attachmentService.presignUpload('user-editor', {
          filename: 'test.bin',
          fileSize: 10.75 as any,
          mimeType: 'text/plain',
          fileSha256: 'validhash123',
          docId: 'doc-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects oversized fileSha256 (> 64 chars) with 400 Bad Request', async () => {
      await expect(
        attachmentService.presignUpload('user-editor', {
          filename: 'test.bin',
          fileSize: 1024,
          mimeType: 'text/plain',
          fileSha256: 'a'.repeat(65),
          docId: 'doc-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts file exactly at 100MB limit', async () => {
      const exact100MbDto: PresignUploadDto = {
        filename: 'exact-100mb.bin',
        fileSize: 100 * 1024 * 1024,
        mimeType: 'application/octet-stream',
        fileSha256: 'exact100mbhash',
        docId: 'doc-1',
      };

      const res = await attachmentService.presignUpload('user-editor', exact100MbDto);
      expect(res.isHitDeduplication).toBe(false);
      expect(res.uploadUrl).toBeDefined();
      expect(res.attachmentId).toBeDefined();
    });
  });

  describe('2. Metadata Validation & Permission Enforcement', () => {
    it('throws 400 when missing required metadata', async () => {
      const invalidDto: any = {
        fileSize: 1024,
        docId: 'doc-1',
      };
      await expect(
        attachmentService.presignUpload('user-editor', invalidDto),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws 404 when target document does not exist or is deleted', async () => {
      const notFoundDto: PresignUploadDto = {
        filename: 'report.pdf',
        fileSize: 2048,
        mimeType: 'application/pdf',
        fileSha256: 'reportsha256',
        docId: 'doc-nonexistent',
      };
      await expect(
        attachmentService.presignUpload('user-editor', notFoundDto),
      ).rejects.toThrow(NotFoundException);

      const deletedDto: PresignUploadDto = {
        ...notFoundDto,
        docId: 'doc-deleted',
      };
      await expect(
        attachmentService.presignUpload('user-editor', deletedDto),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws 403 when user only has read-only permission (VIEWER)', async () => {
      const dto: PresignUploadDto = {
        filename: 'diagram.png',
        fileSize: 5000,
        mimeType: 'image/png',
        fileSha256: 'diagramsha256',
        docId: 'doc-1',
      };
      await expect(
        attachmentService.presignUpload('user-viewer', dto),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws 404 (obfuscation) when user has no access to restricted document', async () => {
      const dto: PresignUploadDto = {
        filename: 'secret.pdf',
        fileSize: 5000,
        mimeType: 'application/pdf',
        fileSha256: 'secretsha256',
        docId: 'doc-restricted',
      };
      // user-other-ws is not a member of ws-1
      await expect(
        attachmentService.presignUpload('user-other-ws', dto),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('3. SHA-256 Deduplication (秒传去重) & Presigned PUT URL', () => {
    const testSha256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

    it('generates 10-minute temporary S3 PUT presigned URL when deduplication misses', async () => {
      const dto: PresignUploadDto = {
        filename: 'presentation.pptx',
        fileSize: 1024 * 1024,
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        fileSha256: testSha256,
        docId: 'doc-1',
      };

      const result = await attachmentService.presignUpload('user-editor', dto);

      expect(result.isHitDeduplication).toBe(false);
      expect(result.fileKey).toContain('workspaces/ws-1/attachments/');
      expect(result.uploadUrl).toContain('syncnote-assets');
      expect(result.uploadUrl).toContain('X-Amz-Expires=600');
      expect(result.attachmentId).toBeDefined();

      // Marked as PENDING in persisted Attachment row
      expect(attachmentDb.get(result.attachmentId)?.status).toBe('PENDING');

      // Verified minioService.getPresignedPutUrl was called with 600s
      expect(mockMinio.getPresignedPutUrl).toHaveBeenCalledWith(result.fileKey, 600);
    });

    it('does not deduplicate if prior upload is still PENDING (not confirmed yet)', async () => {
      const dto: PresignUploadDto = {
        filename: 'presentation.pptx',
        fileSize: 1024 * 1024,
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        fileSha256: 'sha-unconfirmed-123',
        docId: 'doc-1',
      };

      // First upload
      const res1 = await attachmentService.presignUpload('user-editor', dto);
      expect(res1.isHitDeduplication).toBe(false);

      // Second upload before confirm
      const res2 = await attachmentService.presignUpload('user-editor', dto);
      expect(res2.isHitDeduplication).toBe(false);
      expect(res2.attachmentId).not.toBe(res1.attachmentId);
    });

    it('instant deduplication (秒传) hits after prior upload is confirmed', async () => {
      const dto: PresignUploadDto = {
        filename: 'original-video.mp4',
        fileSize: 15 * 1024 * 1024,
        mimeType: 'video/mp4',
        fileSha256: 'unique-video-sha256-hash',
        docId: 'doc-1',
      };

      // 1. Initial upload (miss)
      const initialUpload = await attachmentService.presignUpload('user-editor', dto);
      expect(initialUpload.isHitDeduplication).toBe(false);
      const initialKey = initialUpload.fileKey;

      // 2. Client finishes direct upload and confirms
      s3Storage.add(initialUpload.fileKey);
      await attachmentService.confirmUpload('user-editor', {
        attachmentId: initialUpload.attachmentId,
      });

      // 3. Another user uploads identical file with same SHA-256 in the same workspace
      const duplicateDto: PresignUploadDto = {
        filename: 'duplicate-video-renamed.mp4',
        fileSize: 15 * 1024 * 1024,
        mimeType: 'video/mp4',
        fileSha256: 'unique-video-sha256-hash',
        docId: 'doc-1',
      };

      const deduplicated = await attachmentService.presignUpload('user-editor', duplicateDto);

      // Hit deduplication!
      expect(deduplicated.isHitDeduplication).toBe(true);
      expect(deduplicated.uploadUrl).toBeUndefined();
      expect(deduplicated.fileKey).toBe(initialKey); // Reused identical storage key!
      expect(deduplicated.attachmentId).not.toBe(initialUpload.attachmentId);

      // Deduplicated record is immediately CONFIRMED in DB
      expect(attachmentDb.get(deduplicated.attachmentId)?.status).toBe('CONFIRMED');

      // Audit log recorded ATTACHMENT_UPLOAD
      const audit = auditLogDb.find(
        (l) => l.action === AuditAction.ATTACHMENT_UPLOAD && l.details.isHitDeduplication === true,
      );
      expect(audit).toBeDefined();
    });

    it('isolates deduplication across different workspaces', async () => {
      const sha = 'cross-workspace-sha256';
      // ws-1 upload & confirmed
      const ws1Dto: PresignUploadDto = {
        filename: 'file.pdf',
        fileSize: 1024,
        mimeType: 'application/pdf',
        fileSha256: sha,
        docId: 'doc-1',
      };
      const ws1Res = await attachmentService.presignUpload('user-editor', ws1Dto);
      s3Storage.add(ws1Res.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: ws1Res.attachmentId });

      // ws-2 upload identical file
      const ws2Dto: PresignUploadDto = {
        filename: 'file.pdf',
        fileSize: 1024,
        mimeType: 'application/pdf',
        fileSha256: sha,
        workspaceId: 'ws-2',
      };
      const ws2Res = await attachmentService.presignUpload('user-other-ws', ws2Dto);

      // Must NOT deduplicate from ws-1
      expect(ws2Res.isHitDeduplication).toBe(false);
      expect(ws2Res.fileKey).toContain('workspaces/ws-2/');
    });
  });

  describe('4. Upload Confirmation POST /api/v1/attachments/confirm', () => {
    it('rejects confirmation before bytes exist in storage or when the stored size is wrong', async () => {
      const upload = await attachmentService.presignUpload('user-editor', {
        filename: 'incomplete.txt', fileSize: 100, mimeType: 'text/plain', fileSha256: 'missing-hash', docId: 'doc-1',
      });
      await expect(attachmentService.confirmUpload('user-editor', { attachmentId: upload.attachmentId }))
        .rejects.toThrow('尚未上传完成');
      mockMinio.statObject.mockResolvedValueOnce({ size: 101 });
      await expect(attachmentService.confirmUpload('user-editor', { attachmentId: upload.attachmentId }))
        .rejects.toThrow('实际文件大小');
    });
    it('throws 404 when attachmentId does not exist', async () => {
      await expect(
        attachmentService.confirmUpload('user-editor', { attachmentId: 'att-nonexistent' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws 403 when confirming user is not the uploader', async () => {
      const upload = await attachmentService.presignUpload('user-editor', {
        filename: 'spec.pdf',
        fileSize: 500,
        mimeType: 'application/pdf',
        fileSha256: 'specsha256',
        docId: 'doc-1',
      });

      await expect(
        attachmentService.confirmUpload('user-other-ws', { attachmentId: upload.attachmentId }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('confirms successfully and returns AttachmentDto', async () => {
      const upload = await attachmentService.presignUpload('user-editor', {
        filename: 'spec.pdf',
        fileSize: 500,
        mimeType: 'application/pdf',
        fileSha256: 'specsha256',
        docId: 'doc-1',
      });

      s3Storage.add(upload.fileKey);
      const confirmed = await attachmentService.confirmUpload('user-editor', {
        attachmentId: upload.attachmentId,
      });

      expect(confirmed.id).toBe(upload.attachmentId);
      expect(confirmed.filename).toBe('spec.pdf');
      expect(confirmed.fileSize).toBe(500);
      expect(confirmed.mimeType).toBe('application/pdf');
      expect(confirmed.fileKey).toBe(upload.fileKey);

      expect(attachmentDb.get(confirmed.id)?.status).toBe('CONFIRMED');
    });
  });

  describe('5. Document Attachments List GET /api/v1/documents/:docId/attachments', () => {
    it('returns only confirmed attachments and excludes pending uploads', async () => {
      // 1. Confirmed attachment
      const up1 = await attachmentService.presignUpload('user-editor', {
        filename: 'doc-attachment-1.png',
        fileSize: 1200,
        mimeType: 'image/png',
        fileSha256: 'sha-list-1',
        docId: 'doc-1',
      });
      s3Storage.add(up1.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: up1.attachmentId });

      // 2. Pending attachment (not confirmed)
      await attachmentService.presignUpload('user-editor', {
        filename: 'doc-attachment-unconfirmed.png',
        fileSize: 1500,
        mimeType: 'image/png',
        fileSha256: 'sha-list-pending',
        docId: 'doc-1',
      });

      const list = await attachmentService.getAttachmentsByDoc('user-editor', 'doc-1');
      expect(list.length).toBe(1);
      expect(list[0].id).toBe(up1.attachmentId);
      expect(list[0].filename).toBe('doc-attachment-1.png');
    });

    it('allows guest with valid shareToken and READ permission to list attachments', async () => {
      const list = await attachmentService.getAttachmentsByDoc('guest_123', 'doc-1', {
        docId: 'doc-1',
        permission: 'READ',
      });
      expect(Array.isArray(list)).toBe(true);
    });
  });

  describe('6. Temporary GET Presigned Download URL GET /api/v1/attachments/:attId/download', () => {
    it('throws 404 if attachment not found', async () => {
      await expect(
        attachmentService.getDownloadUrl('user-editor', 'att-not-found'),
      ).rejects.toThrow(NotFoundException);
    });

    it('generates 10-minute temporary download URL with filename', async () => {
      const upload = await attachmentService.presignUpload('user-editor', {
        filename: 'download-me.docx',
        fileSize: 4000,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        fileSha256: 'downloadsha',
        docId: 'doc-1',
      });
      s3Storage.add(upload.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: upload.attachmentId });

      const downloadRes = await attachmentService.getDownloadUrl('user-editor', upload.attachmentId);
      expect(downloadRes.filename).toBe('download-me.docx');
      expect(downloadRes.downloadUrl).toContain('syncnote-assets');
      expect(downloadRes.downloadUrl).toContain('X-Amz-Expires=600');
      expect(mockMinio.getPresignedGetUrl).toHaveBeenCalledWith(upload.fileKey, 600);
    });

    it('allows guest with shareToken on document to download attachment', async () => {
      const upload = await attachmentService.presignUpload('user-editor', {
        filename: 'shared-guide.pdf',
        fileSize: 2048,
        mimeType: 'application/pdf',
        fileSha256: 'sharedguidesha',
        docId: 'doc-1',
      });
      s3Storage.add(upload.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: upload.attachmentId });

      const res = await attachmentService.getDownloadUrl('guest_user', upload.attachmentId, {
        docId: 'doc-1',
        permission: 'READ',
      });
      expect(res.downloadUrl).toBeDefined();
      expect(res.filename).toBe('shared-guide.pdf');
    });

    it('blocks non-image attachment download when the share disallows export', async () => {
      const upload = await attachmentService.presignUpload('user-editor', {
        filename: 'no-export.pdf',
        fileSize: 2048,
        mimeType: 'application/pdf',
        fileSha256: 'noexportsha',
        docId: 'doc-1',
      });
      s3Storage.add(upload.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: upload.attachmentId });

      await expect(
        attachmentService.getDownloadUrl('guest_user', upload.attachmentId, {
          docId: 'doc-1',
          permission: 'READ',
          allowExport: false,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('still allows inline image preview when the share disallows export', async () => {
      const upload = await attachmentService.presignUpload('user-editor', {
        filename: 'preview-only.png',
        fileSize: 512,
        mimeType: 'image/png',
        fileSha256: 'previewonlysha',
        docId: 'doc-1',
      });
      s3Storage.add(upload.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: upload.attachmentId });

      const res = await attachmentService.getDownloadUrl('guest_user', upload.attachmentId, {
        docId: 'doc-1',
        permission: 'READ',
        allowExport: false,
      });
      expect(res.downloadUrl).toBeDefined();
    });
  });

  describe('7. Attachment Deletion DELETE /api/v1/attachments/:attId with Deduplication Safety', () => {
    it('throws 403 when user does not have edit permission on document', async () => {
      const upload = await attachmentService.presignUpload('user-editor', {
        filename: 'protected.pdf',
        fileSize: 1000,
        mimeType: 'application/pdf',
        fileSha256: 'protectedsha',
        docId: 'doc-1',
      });
      s3Storage.add(upload.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: upload.attachmentId });

      await expect(
        attachmentService.deleteAttachment('user-viewer', upload.attachmentId),
      ).rejects.toThrow(ForbiddenException);
    });

    it('does NOT delete physical S3 object if other attachments still reference the same fileKey (deduplicated)', async () => {
      const sha = 'shared-multiref-sha';
      // First attachment
      const up1 = await attachmentService.presignUpload('user-editor', {
        filename: 'photo1.jpg',
        fileSize: 5000,
        mimeType: 'image/jpeg',
        fileSha256: sha,
        docId: 'doc-1',
      });
      s3Storage.add(up1.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: up1.attachmentId });

      // Second attachment (deduplicated)
      const up2 = await attachmentService.presignUpload('user-editor', {
        filename: 'photo2.jpg',
        fileSize: 5000,
        mimeType: 'image/jpeg',
        fileSha256: sha,
        docId: 'doc-1',
      });

      expect(up1.fileKey).toBe(up2.fileKey);

      // Delete first attachment
      const del1 = await attachmentService.deleteAttachment('user-editor', up1.attachmentId);
      expect(del1.success).toBe(true);

      // Because up2 still references up1.fileKey, physical S3 deletion must NOT be called
      expect(mockMinio.deleteObject).not.toHaveBeenCalled();

      // Now delete the second (last) reference
      const del2 = await attachmentService.deleteAttachment('user-editor', up2.attachmentId);
      expect(del2.success).toBe(true);

      // Now that remaining count is 0, physical S3 deletion IS called!
      expect(mockMinio.deleteObject).toHaveBeenCalledWith(up1.fileKey);
    });

    it('handles workspace-level attachments (docId = null) for download and deletion permissions', async () => {
      // Create workspace attachment without docId
      const wsUpload = await attachmentService.presignUpload('user-editor', {
        filename: 'workspace-guide.pdf',
        fileSize: 2000,
        mimeType: 'application/pdf',
        fileSha256: 'wsguidesha',
        workspaceId: 'ws-1',
      });
      s3Storage.add(wsUpload.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: wsUpload.attachmentId });

      // Non-member access throws Forbidden
      await expect(
        attachmentService.getDownloadUrl('user-other-ws', wsUpload.attachmentId),
      ).rejects.toThrow(ForbiddenException);

      // Workspace member download succeeds
      const dl = await attachmentService.getDownloadUrl('user-viewer', wsUpload.attachmentId);
      expect(dl.filename).toBe('workspace-guide.pdf');

      // Non-admin non-creator cannot delete
      await expect(
        attachmentService.deleteAttachment('user-viewer', wsUpload.attachmentId),
      ).rejects.toThrow(ForbiddenException);

      // Workspace Admin can delete
      const delRes = await attachmentService.deleteAttachment('user-admin', wsUpload.attachmentId);
      expect(delRes.success).toBe(true);
    });
  });

  describe('8. Controller Endpoints Integration', () => {
    it('AttachmentController exposes all API-55 ~ API-59 methods', async () => {
      // API-56: Presign Upload
      const presignRes = await attachmentController.presignUpload('user-editor', {
        filename: 'controller-test.pdf',
        fileSize: 1024,
        mimeType: 'application/pdf',
        fileSha256: 'ctrlsha256',
        docId: 'doc-1',
      });
      expect(presignRes.attachmentId).toBeDefined();

      // API-57: Confirm Upload
      s3Storage.add(presignRes.fileKey);
      const confirmRes = await attachmentController.confirmUpload('user-editor', {
        attachmentId: presignRes.attachmentId,
      });
      expect(confirmRes.id).toBe(presignRes.attachmentId);

      // API-55: List Attachments
      const listRes = await attachmentController.getAttachmentsByDoc(
        { id: 'user-editor' },
        'doc-1',
      );
      expect(listRes.some((a) => a.id === presignRes.attachmentId)).toBe(true);

      // API-58: Download URL
      const dlRes = await attachmentController.getDownloadUrl(
        { id: 'user-editor' },
        presignRes.attachmentId,
      );
      expect(dlRes.downloadUrl).toBeDefined();

      // API-59: Delete Attachment
      const delRes = await attachmentController.deleteAttachment(
        'user-editor',
        presignRes.attachmentId,
      );
      expect(delRes.success).toBe(true);
    });
  });

  describe('9. MinioService Direct Unit Tests', () => {
    it('initializes and generates offline AWS-V4 presigned PUT and GET URLs', async () => {
      const realMinioService = new MinioService({
        get: (key: string) => {
          if (key === 'MINIO_ENDPOINT') return 'localhost';
          if (key === 'MINIO_PORT') return '9000';
          if (key === 'MINIO_USE_SSL') return 'false';
          if (key === 'MINIO_ROOT_USER') return 'minioadmin';
          if (key === 'MINIO_ROOT_PASSWORD') return 'minioadmin';
          if (key === 'MINIO_BUCKET') return 'syncnote-assets';
          if (key === 'MINIO_REGION') return 'us-east-1';
          return null;
        },
      } as any);

      expect(realMinioService.getBucket()).toBe('syncnote-assets');
      expect(realMinioService.getClient()).toBeDefined();

      const putUrl = await realMinioService.getPresignedPutUrl('test/upload.txt', 600);
      expect(putUrl).toContain('http://localhost:9000/syncnote-assets/test/upload.txt');
      expect(putUrl).toContain('X-Amz-Algorithm=AWS4-HMAC-SHA256');
      expect(putUrl).toContain('X-Amz-Expires=600');

      const getUrl = await realMinioService.getPresignedGetUrl('test/upload.txt', 600);
      expect(getUrl).toContain('http://localhost:9000/syncnote-assets/test/upload.txt');
      expect(getUrl).toContain('X-Amz-Algorithm=AWS4-HMAC-SHA256');
      expect(getUrl).toContain('X-Amz-Expires=600');

      // deleteObject should safely catch error when storage offline
      await expect(realMinioService.deleteObject('non-existent.txt')).resolves.not.toThrow();
    });
  });

  describe('10. Critical Edge Cases & Security Defenses', () => {
    it('abandoned uploads (whose Redis PENDING status expired) never hit deduplication and never appear in document attachments list', async () => {
      // 1. User starts presign upload
      const abandoned = await attachmentService.presignUpload('user-editor', {
        filename: 'abandoned-file.pdf',
        fileSize: 4096,
        mimeType: 'application/pdf',
        fileSha256: 'abandoned-hash-999',
        docId: 'doc-1',
      });

      // 2. Abandoned upload remains PENDING (unconfirmed) in persistent DB status
      expect(attachmentDb.get(abandoned.attachmentId)?.status).toBe('PENDING');

      // 3. Document attachment list must NOT return the abandoned upload
      const list = await attachmentService.getAttachmentsByDoc('user-editor', 'doc-1');
      expect(list.some((a) => a.id === abandoned.attachmentId)).toBe(false);

      // 4. Subsequent upload with identical hash must NOT hit deduplication!
      const subsequent = await attachmentService.presignUpload('user-editor', {
        filename: 'another-file.pdf',
        fileSize: 4096,
        mimeType: 'application/pdf',
        fileSha256: 'abandoned-hash-999',
        docId: 'doc-1',
      });
      expect(subsequent.isHitDeduplication).toBe(false);
      expect(subsequent.uploadUrl).toBeDefined();

      // 5. Attempting to download the abandoned unconfirmed upload throws 404
      await expect(
        attachmentService.getDownloadUrl('user-editor', abandoned.attachmentId),
      ).rejects.toThrow(NotFoundException);
    });

    it('blocks workspace VIEWER from uploading attachments even when docId is omitted', async () => {
      await expect(
        attachmentService.presignUpload('user-viewer', {
          filename: 'viewer-hack.zip',
          fileSize: 1024,
          mimeType: 'application/zip',
          fileSha256: 'viewer-hack-sha',
          workspaceId: 'ws-1',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('confirmUpload is idempotent and does not create duplicate audit logs on retry', async () => {
      const upload = await attachmentService.presignUpload('user-editor', {
        filename: 'retry-test.pdf',
        fileSize: 2048,
        mimeType: 'application/pdf',
        fileSha256: 'retry-sha-001',
        docId: 'doc-1',
      });

      const initialAuditCount = auditLogDb.length;

      // First confirmation
      s3Storage.add(upload.fileKey);
      const res1 = await attachmentService.confirmUpload('user-editor', {
        attachmentId: upload.attachmentId,
      });
      expect(res1.id).toBe(upload.attachmentId);
      expect(auditLogDb.length).toBe(initialAuditCount + 1);

      // Second confirmation (network retry / idempotency test)
      s3Storage.add(upload.fileKey);
      const res2 = await attachmentService.confirmUpload('user-editor', {
        attachmentId: upload.attachmentId,
      });
      expect(res2.id).toBe(upload.attachmentId);
      // No duplicate audit log inserted!
      expect(auditLogDb.length).toBe(initialAuditCount + 1);
    });

    it('blocks share guests from presigning, confirming, or deleting attachments via controller', async () => {
      const guestUser = {
        id: 'guest_tk123',
        isShareGuest: true,
        sharePayload: { docId: 'doc-1', permission: 'EDIT' },
      };

      await expect(
        attachmentController.presignUpload(guestUser, {
          filename: 'guest.pdf',
          fileSize: 1024,
          mimeType: 'application/pdf',
          fileSha256: 'guestsha',
          docId: 'doc-1',
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        attachmentController.confirmUpload(guestUser, {
          attachmentId: 'att-some-id',
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        attachmentController.deleteAttachment(guestUser, 'att-some-id'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('enforces hard workspace storage quota on non-deduplicated presign uploads', async () => {
      workspaceMemberDb.set('ws-quota-small_user-editor', {
        workspaceId: 'ws-quota-small',
        userId: 'user-editor',
        role: UserRole.EDITOR,
      });

      const first = await attachmentService.presignUpload('user-editor', {
        filename: 'fits-quota.bin',
        fileSize: 8 * 1024,
        mimeType: 'application/octet-stream',
        fileSha256: 'quota-sha-1',
        workspaceId: 'ws-quota-small',
      });
      expect(first.attachmentId).toBeDefined();

      await expect(
        attachmentService.presignUpload('user-editor', {
          filename: 'exceeds-quota.bin',
          fileSize: 4 * 1024,
          mimeType: 'application/octet-stream',
          fileSha256: 'quota-sha-2',
          workspaceId: 'ws-quota-small',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('only reserves space for one of two concurrent requests that cannot both fit', async () => {
      workspaceMemberDb.set('ws-quota-small_user-editor', {
        workspaceId: 'ws-quota-small', userId: 'user-editor', role: UserRole.EDITOR,
      });
      const meta = {
        workspaceId: 'ws-quota-small', fileSize: 6 * 1024, mimeType: 'application/octet-stream',
      };
      const results = await Promise.allSettled(['first', 'second'].map((name) =>
        attachmentService.presignUpload('user-editor', { ...meta, filename: name, fileSha256: name }),
      ));
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results).toContainEqual({ status: 'rejected', reason: expect.any(BadRequestException) });
      expect(attachmentDb.size).toBe(1);
    });

    it('keeps the object while a surviving document or version refers to an earlier removed attachment ID', async () => {
      const meta = {
        filename: 'shared.png', fileSize: 1024, mimeType: 'image/png', fileSha256: 'shared-ref',
      };
      const original = await attachmentService.presignUpload('user-editor', { ...meta, docId: 'doc-1' });
      s3Storage.add(original.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: original.attachmentId });
      const alias = await attachmentService.presignUpload('user-editor', { ...meta, docId: 'doc-1' });
      const contentAst = { type: 'doc', content: [{ type: 'image', attrs: { attachmentId: original.attachmentId } }] };
      documentDb.get('doc-deleted').contentAst = contentAst;
      versionDb.push({ docId: 'doc-1', contentAst });

      await attachmentService.deleteAttachment('user-editor', original.attachmentId);
      await attachmentService.deleteAttachment('user-editor', alias.attachmentId);
      expect(mockMinio.deleteObject).not.toHaveBeenCalled();
      expect(await attachmentService.getAttachmentsByDoc('user-editor', 'doc-1')).toEqual([]);
      await expect(attachmentService.getDownloadUrl('user-editor', original.attachmentId))
        .rejects.toThrow(NotFoundException);

      versionDb.length = 0;
      await attachmentService.cleanupUnusedObjects('ws-1', [alias]);
      expect(mockMinio.deleteObject).not.toHaveBeenCalled();

      delete documentDb.get('doc-deleted').contentAst;
      await attachmentService.cleanupUnusedObjects('ws-1', [alias]);
      expect(mockMinio.deleteObject).toHaveBeenCalledWith(alias.fileKey);
      expect(attachmentDb.size).toBe(0);
    });

    it('keeps removed records when object storage deletion fails and clears them on retry', async () => {
      const attachment = await attachmentService.presignUpload('user-editor', {
        filename: 'retry.png', fileSize: 1024, mimeType: 'image/png', fileSha256: 'retry-delete', docId: 'doc-1',
      });
      s3Storage.add(attachment.fileKey);
      await attachmentService.confirmUpload('user-editor', { attachmentId: attachment.attachmentId });
      mockMinio.deleteObject.mockResolvedValueOnce(false);

      await attachmentService.deleteAttachment('user-editor', attachment.attachmentId);
      expect(attachmentDb.get(attachment.attachmentId)?.removedAt).toBeInstanceOf(Date);
      expect(s3Storage.has(attachment.fileKey)).toBe(true);

      await attachmentService.cleanupUnusedObjects('ws-1', [attachment]);
      expect(attachmentDb.has(attachment.attachmentId)).toBe(false);
      expect(s3Storage.has(attachment.fileKey)).toBe(false);
    });

    it('garbage-collects physical MinIO object only when refcount across rows and active versions drops to 0', async () => {
      const upload = await attachmentService.presignUpload('user-editor', {
        filename: 'shared-asset.png',
        fileSize: 2048,
        mimeType: 'image/png',
        fileSha256: 'gc-shared-sha',
        docId: 'doc-1',
      });
      s3Storage.add(upload.fileKey);
      await attachmentService.confirmUpload('user-editor', {
        attachmentId: upload.attachmentId,
      });

      const dedup = await attachmentService.presignUpload('user-editor', {
        filename: 'shared-asset-copy.png',
        fileSize: 2048,
        mimeType: 'image/png',
        fileSha256: 'gc-shared-sha',
        docId: 'doc-1',
      });
      expect(dedup.isHitDeduplication).toBe(true);
      expect(s3Storage.has(upload.fileKey)).toBe(true);

      // Delete first reference -> second reference still exists, MinIO object must stay
      await attachmentService.deleteAttachment('user-editor', upload.attachmentId);
      expect(minioService.deleteObject).not.toHaveBeenCalled();
      expect(s3Storage.has(upload.fileKey)).toBe(true);

      // Delete last reference -> refcount hits 0 -> MinIO object physically deleted
      await attachmentService.deleteAttachment('user-editor', dedup.attachmentId);
      expect(minioService.deleteObject).toHaveBeenCalledWith(upload.fileKey);
      expect(s3Storage.has(upload.fileKey)).toBe(false);
    });
  });

  describe('11. Same-Origin Proxy Streaming & Dual-Endpoint MinIO Architecture', () => {
    it('defaults to same-origin proxy mode and streams uploads/downloads with XSS-safe headers', async () => {
      const proxyService = new AttachmentService(
        (attachmentService as any).prisma,
        mockMinio,
        permissionGuard,
        { get: () => null } as any,
      );

      const pngBytes = Buffer.from('fake-png-binary-content-123');
      const pngSha = createHash('sha256').update(pngBytes).digest('hex');

      const presign = await proxyService.presignUpload('user-editor', {
        filename: 'diagram.png',
        fileSize: pngBytes.length,
        mimeType: 'image/png',
        fileSha256: pngSha,
        docId: 'doc-1',
      });

      expect(presign.isHitDeduplication).toBe(false);
      expect(presign.uploadUrl).toMatch(/^\/api\/v1\/attachments\/.+\/content\?ticket=/);
      expect(presign.uploadUrl).not.toContain('localhost:9000');

      const ticket = new URL(`http://localhost${presign.uploadUrl}`).searchParams.get('ticket')!;
      const confirmed = await proxyService.uploadContentByTicket(
        presign.attachmentId,
        ticket,
        Readable.from(pngBytes),
        String(pngBytes.length),
      );
      expect(confirmed.id).toBe(presign.attachmentId);
      expect(attachmentDb.get(presign.attachmentId)?.status).toBe('CONFIRMED');
      expect(s3Buffers.get(presign.fileKey)?.equals(pngBytes)).toBe(true);

      // Duplicate overwrite on already confirmed attachment is rejected
      await expect(
        proxyService.uploadContentByTicket(
          presign.attachmentId,
          ticket,
          Readable.from(pngBytes),
          String(pngBytes.length),
        ),
      ).rejects.toThrow(ConflictException);

      // confirmUpload remains idempotent without touching S3 again
      await expect(
        proxyService.confirmUpload('user-editor', { attachmentId: presign.attachmentId }),
      ).resolves.toMatchObject({ id: presign.attachmentId });

      const dl = await proxyService.getDownloadUrl('user-editor', presign.attachmentId);
      expect(dl.downloadUrl).toMatch(/^\/api\/v1\/attachments\/.+\/content\?ticket=/);
      expect(dl.downloadUrl).not.toContain('localhost:9000');

      const dlTicket = new URL(`http://localhost${dl.downloadUrl}`).searchParams.get('ticket')!;
      const streamed = await proxyService.streamContentByTicket(presign.attachmentId, dlTicket);
      expect(streamed.disposition).toBe('inline');
      expect(streamed.contentType).toBe('image/png');
      const downloadedChunks: Buffer[] = [];
      for await (const chunk of streamed.stream) {
        downloadedChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      expect(Buffer.concat(downloadedChunks).equals(pngBytes)).toBe(true);

      const ranged = await proxyService.streamContentByTicket(
        presign.attachmentId,
        dlTicket,
        'bytes=0-3',
      );
      expect(ranged.statusCode).toBe(206);
      expect(ranged.contentLength).toBe(4);
      expect(ranged.contentRange).toBe(`bytes 0-3/${pngBytes.length}`);
      const rangedChunks: Buffer[] = [];
      for await (const chunk of ranged.stream) {
        rangedChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      expect(Buffer.concat(rangedChunks).equals(pngBytes.subarray(0, 4))).toBe(true);

      const suffix = await proxyService.streamContentByTicket(
        presign.attachmentId,
        dlTicket,
        'bytes=-4',
      );
      expect(suffix.contentRange).toBe(`bytes ${pngBytes.length - 4}-${pngBytes.length - 1}/${pngBytes.length}`);
      const suffixChunks: Buffer[] = [];
      for await (const chunk of suffix.stream) {
        suffixChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      expect(Buffer.concat(suffixChunks).equals(pngBytes.subarray(-4))).toBe(true);

      await expect(
        proxyService.streamContentByTicket(presign.attachmentId, dlTicket, 'bytes=999999-'),
      ).rejects.toMatchObject({ status: HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE });
    });

    it('destroys the request stream when the object store fails mid-upload', async () => {
      const proxyService = new AttachmentService(
        (attachmentService as any).prisma,
        mockMinio,
        permissionGuard,
        { get: () => null } as any,
      );

      const bytes = Buffer.from('stream-cleanup');
      const sha = createHash('sha256').update(bytes).digest('hex');
      const presign = await proxyService.presignUpload('user-editor', {
        filename: 'cleanup.txt',
        fileSize: bytes.length,
        mimeType: 'text/plain',
        fileSha256: sha,
        docId: 'doc-1',
      });
      const ticket = new URL(`http://localhost${presign.uploadUrl}`).searchParams.get('ticket')!;
      const source = new PassThrough();
      const originalPut = mockMinio.putObjectStream.getMockImplementation();
      mockMinio.putObjectStream.mockImplementationOnce(async () => {
        throw new Error('object store unavailable');
      });

      const pending = proxyService.uploadContentByTicket(
        presign.attachmentId,
        ticket,
        source,
        String(bytes.length),
      );
      source.write(bytes.subarray(0, 4));

      await expect(pending).rejects.toThrow('object store unavailable');
      expect(source.destroyed).toBe(true);

      if (originalPut) mockMinio.putObjectStream.mockImplementation(originalPut);
    });

    it('rechecks membership before accepting a previously issued upload ticket', async () => {
      const proxyService = new AttachmentService(
        (attachmentService as any).prisma,
        mockMinio,
        permissionGuard,
        { get: () => null } as any,
      );

      const bytes = Buffer.from('upload-recheck');
      const sha = createHash('sha256').update(bytes).digest('hex');
      const presign = await proxyService.presignUpload('user-editor', {
        filename: 'upload-recheck.txt',
        fileSize: bytes.length,
        mimeType: 'text/plain',
        fileSha256: sha,
        docId: 'doc-1',
      });
      const ticket = new URL(`http://localhost${presign.uploadUrl}`).searchParams.get('ticket')!;

      workspaceMemberDb.delete('ws-1_user-editor');
      await expect(
        proxyService.uploadContentByTicket(
          presign.attachmentId,
          ticket,
          Readable.from(bytes),
          String(bytes.length),
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rechecks current share state before serving a previously issued download ticket', async () => {
      const proxyService = new AttachmentService(
        (attachmentService as any).prisma,
        mockMinio,
        permissionGuard,
        { get: () => null } as any,
      );

      const bytes = Buffer.from('share-recheck');
      const sha = createHash('sha256').update(bytes).digest('hex');
      const presign = await proxyService.presignUpload('user-editor', {
        filename: 'share-recheck.txt',
        fileSize: bytes.length,
        mimeType: 'text/plain',
        fileSha256: sha,
        docId: 'doc-1',
      });
      const uploadTicket = new URL(`http://localhost${presign.uploadUrl}`).searchParams.get('ticket')!;
      await proxyService.uploadContentByTicket(
        presign.attachmentId,
        uploadTicket,
        Readable.from(bytes),
        String(bytes.length),
      );

      shareDb.set('share-1', {
        shareToken: 'share-1',
        docId: 'doc-1',
        permission: 'READ',
        allowExport: true,
        disableCopy: false,
        expiresAt: null,
      });
      const dl = await proxyService.getDownloadUrl('guest_user', presign.attachmentId, {
        docId: 'doc-1',
        shareToken: 'share-1',
        permission: 'READ',
        allowExport: true,
      });
      const dlTicket = new URL(`http://localhost${dl.downloadUrl}`).searchParams.get('ticket')!;

      shareDb.delete('share-1');
      await expect(
        proxyService.streamContentByTicket(presign.attachmentId, dlTicket),
      ).rejects.toThrow(NotFoundException);
    });

    it('rechecks current membership before serving a previously issued download ticket', async () => {
      const proxyService = new AttachmentService(
        (attachmentService as any).prisma,
        mockMinio,
        permissionGuard,
        { get: () => null } as any,
      );

      const bytes = Buffer.from('membership-recheck');
      const sha = createHash('sha256').update(bytes).digest('hex');
      const presign = await proxyService.presignUpload('user-editor', {
        filename: 'recheck.txt',
        fileSize: bytes.length,
        mimeType: 'text/plain',
        fileSha256: sha,
        docId: 'doc-1',
      });
      const uploadTicket = new URL(`http://localhost${presign.uploadUrl}`).searchParams.get('ticket')!;
      await proxyService.uploadContentByTicket(
        presign.attachmentId,
        uploadTicket,
        Readable.from(bytes),
        String(bytes.length),
      );

      const dl = await proxyService.getDownloadUrl('user-editor', presign.attachmentId);
      const dlTicket = new URL(`http://localhost${dl.downloadUrl}`).searchParams.get('ticket')!;

      workspaceMemberDb.delete('ws-1_user-editor');
      await expect(
        proxyService.streamContentByTicket(presign.attachmentId, dlTicket),
      ).rejects.toThrow(NotFoundException);
    });

    it('forces SVG attachments to download disposition (blocks inline XSS and share allowExport=false)', async () => {
      const proxyService = new AttachmentService(
        (attachmentService as any).prisma,
        mockMinio,
        permissionGuard,
        { get: () => null } as any,
      );

      const svgBytes = Buffer.from('<svg onload="alert(1)"></svg>');
      const svgSha = createHash('sha256').update(svgBytes).digest('hex');

      const presign = await proxyService.presignUpload('user-editor', {
        filename: 'evil.svg',
        fileSize: svgBytes.length,
        mimeType: 'image/svg+xml',
        fileSha256: svgSha,
        docId: 'doc-1',
      });
      const ticket = new URL(`http://localhost${presign.uploadUrl}`).searchParams.get('ticket')!;
      await proxyService.uploadContentByTicket(
        presign.attachmentId,
        ticket,
        Readable.from(svgBytes),
        String(svgBytes.length),
      );

      const dl = await proxyService.getDownloadUrl('user-editor', presign.attachmentId);
      const dlTicket = new URL(`http://localhost${dl.downloadUrl}`).searchParams.get('ticket')!;
      const streamed = await proxyService.streamContentByTicket(presign.attachmentId, dlTicket);
      expect(streamed.disposition).toBe('attachment');
      expect(streamed.contentType).toBe('application/octet-stream');

      await expect(
        proxyService.getDownloadUrl('guest_user', presign.attachmentId, {
          docId: 'doc-1',
          permission: 'READ',
          allowExport: false,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects forged tickets, oversized uploads, and SHA-256 mismatches while cleaning objects', async () => {
      const proxyService = new AttachmentService(
        (attachmentService as any).prisma,
        mockMinio,
        permissionGuard,
        { get: () => null } as any,
      );

      const realBytes = Buffer.from('hello-real-bytes');
      const expectedSha = createHash('sha256').update(realBytes).digest('hex');
      const presign = await proxyService.presignUpload('user-editor', {
        filename: 'doc.txt',
        fileSize: realBytes.length,
        mimeType: 'text/plain',
        fileSha256: expectedSha,
        docId: 'doc-1',
      });
      const ticket = new URL(`http://localhost${presign.uploadUrl}`).searchParams.get('ticket')!;

      await expect(
        proxyService.uploadContentByTicket(
          presign.attachmentId,
          `${ticket}tampered`,
          Readable.from(realBytes),
        ),
      ).rejects.toThrow(UnauthorizedException);

      await expect(
        proxyService.uploadContentByTicket(
          presign.attachmentId,
          ticket,
          Readable.from(realBytes),
          String(101 * 1024 * 1024),
        ),
      ).rejects.toThrow(PayloadTooLargeException);

      const badBytes = Buffer.from('evil-diff-bytes!'); // same 16-byte length, different sha
      await expect(
        proxyService.uploadContentByTicket(
          presign.attachmentId,
          ticket,
          Readable.from(badBytes),
          String(badBytes.length),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(s3Storage.has(presign.fileKey)).toBe(false);
    });

    it('supports dual internal/public MinIO endpoints and rejects sub-path MINIO_PUBLIC_URL', async () => {
      const dualMinio = new MinioService({
        get: (key: string) => {
          if (key === 'MINIO_INTERNAL_ENDPOINT') return 'minio';
          if (key === 'MINIO_PUBLIC_URL') return 'https://s3.noter.example.com';
          if (key === 'MINIO_ROOT_USER') return 'minioadmin';
          if (key === 'MINIO_ROOT_PASSWORD') return 'minioadmin';
          if (key === 'MINIO_BUCKET') return 'syncnote-assets';
          return null;
        },
      } as any);

      const putUrl = await dualMinio.getPresignedPutUrl('workspaces/w/att.png', 600);
      expect(putUrl.startsWith('https://s3.noter.example.com/syncnote-assets/workspaces/w/att.png')).toBe(
        true,
      );
      expect(putUrl).toContain('X-Amz-Algorithm=AWS4-HMAC-SHA256');

      expect(
        () =>
          new MinioService({
            get: (key: string) =>
              key === 'MINIO_PUBLIC_URL' ? 'https://noter.example.com/s3' : null,
          } as any),
      ).toThrow(/MINIO_PUBLIC_URL/);
    });

    it('re-checks lock/ACL and cleans up unreferenced objects on failed confirmUpload', async () => {
      const realBytes = Buffer.from('presigned-bytes!');
      const expectedSha = createHash('sha256').update(realBytes).digest('hex');
      const presign = await attachmentService.presignUpload('user-editor', {
        filename: 'verify.bin',
        fileSize: realBytes.length,
        mimeType: 'application/octet-stream',
        fileSha256: expectedSha,
        docId: 'doc-1',
      });

      s3Storage.add(presign.fileKey);
      mockMinio.inspectObject = jest.fn(async () => ({
        size: realBytes.length,
        sha256: '0'.repeat(64),
      }));

      await expect(
        attachmentService.confirmUpload('user-editor', {
          attachmentId: presign.attachmentId,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockMinio.deleteObject).toHaveBeenCalledWith(presign.fileKey);

      s3Storage.add(presign.fileKey);
      mockMinio.inspectObject = jest.fn(async () => ({
        size: realBytes.length,
        sha256: expectedSha,
      }));
      documentDb.get('doc-1').isLocked = true;
      await expect(
        attachmentService.confirmUpload('user-editor', {
          attachmentId: presign.attachmentId,
        }),
      ).rejects.toThrow(ForbiddenException);
      documentDb.get('doc-1').isLocked = false;
    });
  });
});

