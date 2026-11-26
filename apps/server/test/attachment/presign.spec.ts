import { Test, TestingModule } from '@nestjs/testing';
import { Readable } from 'stream';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
  const workspaceMemberDb = new Map<string, any>();
  const auditLogDb: any[] = [];
  const redisStore = new Map<string, { value: string; expireAt?: number }>();
  const s3Storage = new Set<string>();
  const s3Metadata = new Map<string, { size: number; sha256: string }>();

  let mockPrisma: any;
  let mockRedis: any;
  let mockMinio: any;
  let transactionTail: Promise<void>;

  beforeEach(async () => {
    attachmentDb.clear();
    documentDb.clear();
    workspaceMemberDb.clear();
    auditLogDb.length = 0;
    redisStore.clear();
    s3Storage.clear();
    s3Metadata.clear();
    transactionTail = Promise.resolve();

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
    mockPrisma = {
      $queryRaw: jest.fn(async () => []),
      $transaction: jest.fn(async (callback: (tx: any) => Promise<any>) => {
        const previous = transactionTail;
        let release!: () => void;
        transactionTail = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        try {
          return await callback(mockPrisma);
        } finally {
          release();
        }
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
            if (where.createdAt?.lt && att.createdAt >= where.createdAt.lt) match = false;
            if (where.fileSha256 && att.fileSha256 !== where.fileSha256) match = false;
            if (where.fileKey?.in && !where.fileKey.in.includes(att.fileKey)) match = false;
            if (typeof where.docId === 'string' && att.docId !== where.docId) match = false;
            if (where.docId?.in && !where.docId.in.includes(att.docId)) match = false;
            if (match) list.push(att);
          }
          return list;
        }),
        deleteMany: jest.fn(async ({ where }: any) => {
          let count = 0;
          for (const [id, att] of attachmentDb.entries()) {
            if (where.id?.in?.includes(id) || where.docId?.in?.includes(att.docId)) {
              attachmentDb.delete(id);
              count++;
            }
          }
          return { count };
        }),
        count: jest.fn(async ({ where }: any) => {
          let count = 0;
          for (const att of attachmentDb.values()) {
            let match = true;
            if (where.fileKey && att.fileKey !== where.fileKey) match = false;
            if (where.id && where.id.not && att.id === where.id.not) match = false;
            if (match) count++;
          }
          return count;
        }),
        delete: jest.fn(async ({ where }: any) => {
          const att = attachmentDb.get(where.id);
          if (att) {
            attachmentDb.delete(where.id);
            return att;
          }
          throw new NotFoundException();
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const att = attachmentDb.get(where.id);
          if (!att) throw new NotFoundException();
          Object.assign(att, data);
          return att;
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
      copyObject: jest.fn(async (source: string, destination: string) => {
        const sourceAttachment = [...attachmentDb.values()].find((a: any) => a.fileKey === source);
        if (sourceAttachment) {
          s3Metadata.set(destination, {
            size: Number(sourceAttachment.fileSize),
            sha256: String(sourceAttachment.fileSha256).toLowerCase(),
          });
        } else if (s3Metadata.has(source)) {
          s3Metadata.set(destination, s3Metadata.get(source)!);
        }
        s3Storage.add(destination);
      }),
      deleteObject: jest.fn(async (fileKey: string) => {
        s3Storage.delete(fileKey);
        s3Metadata.delete(fileKey);
        return true;
      }),
      listObjects: jest.fn(async () => []),
      statObject: jest.fn(async (fileKey: string) => {
        if (s3Storage.has(fileKey)) {
          const att = [...attachmentDb.values()].find((a: any) => a.fileKey === fileKey);
          return { size: Number(att?.fileSize || 1024), lastModified: new Date() };
        }
        return null;
      }),
      statObjectStrict: jest.fn(async (fileKey: string) => {
        if (s3Storage.has(fileKey)) {
          const att = [...attachmentDb.values()].find((a: any) => a.fileKey === fileKey);
          return { size: Number(att?.fileSize || 1024), lastModified: new Date() };
        }
        return null;
      }),
      inspectObject: jest.fn(async (fileKey: string) => {
        if (!s3Storage.has(fileKey)) return null;
        const att = [...attachmentDb.values()].find((a: any) => a.fileKey === fileKey);
        if (s3Metadata.has(fileKey)) return s3Metadata.get(fileKey)!;
        return {
          size: Number(att?.fileSize || 1024),
          sha256: String(att?.fileSha256 || '').toLowerCase(),
        };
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

    it('rejects a new object when confirmed and pending usage fills the workspace quota', async () => {
      const fullObject = {
        id: 'quota-full',
        workspaceId: 'ws-1',
        docId: 'doc-1',
        filename: 'quota.bin',
        fileKey: 'workspaces/ws-1/attachments/quota.bin',
        fileSize: BigInt(1024 * 1024 * 1024),
        mimeType: 'application/octet-stream',
        fileSha256: 'quota-full-sha',
        createdBy: 'user-editor',
        createdAt: new Date(),
      };
      attachmentDb.set(fullObject.id, fullObject);
      redisStore.set(`attachment:status:${fullObject.id}`, { value: 'CONFIRMED' });

      await expect(attachmentService.presignUpload('user-editor', {
        filename: 'one-more-byte.bin',
        fileSize: 1,
        mimeType: 'application/octet-stream',
        fileSha256: 'one-more-byte-sha',
        docId: 'doc-1',
      })).rejects.toThrow('存储配额不足');

      expect([...attachmentDb.values()].filter((attachment) => attachment.workspaceId === 'ws-1'))
        .toHaveLength(1);
      expect(mockPrisma.$queryRaw).toHaveBeenCalled();
    });

    it('serializes concurrent reservations so only one request can consume the remaining quota', async () => {
      const usedObject = {
        id: 'quota-used',
        workspaceId: 'ws-1',
        docId: 'doc-1',
        filename: 'used.bin',
        fileKey: 'workspaces/ws-1/attachments/used.bin',
        fileSize: BigInt(910 * 1024 * 1024),
        mimeType: 'application/octet-stream',
        fileSha256: 'quota-used-sha',
        createdBy: 'user-editor',
        createdAt: new Date(),
      };
      attachmentDb.set(usedObject.id, usedObject);
      redisStore.set(`attachment:status:${usedObject.id}`, { value: 'CONFIRMED' });

      const requests = await Promise.allSettled([
        attachmentService.presignUpload('user-editor', {
          filename: 'first-reservation.bin',
          fileSize: 60 * 1024 * 1024,
          mimeType: 'application/octet-stream',
          fileSha256: 'first-reservation-sha',
          docId: 'doc-1',
        }),
        attachmentService.presignUpload('user-editor', {
          filename: 'second-reservation.bin',
          fileSize: 60 * 1024 * 1024,
          mimeType: 'application/octet-stream',
          fileSha256: 'second-reservation-sha',
          docId: 'doc-1',
        }),
      ]);

      expect(requests.filter((request) => request.status === 'fulfilled')).toHaveLength(1);
      expect(requests.filter((request) => request.status === 'rejected')).toHaveLength(1);
      expect([...attachmentDb.values()].filter((attachment) => attachment.workspaceId === 'ws-1'))
        .toHaveLength(2);
    });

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

      // Marked as PENDING in Redis
      const status = await mockRedis.get(`attachment:status:${result.attachmentId}`);
      expect(status).toBe('PENDING');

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
      const confirmedInitial = await attachmentService.confirmUpload('user-editor', {
        attachmentId: initialUpload.attachmentId,
      });
      expect(confirmedInitial.fileKey).not.toBe(initialKey);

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
      expect(deduplicated.fileKey).toBe(confirmedInitial.fileKey); // Reuses the verified immutable object.
      expect(deduplicated.attachmentId).not.toBe(initialUpload.attachmentId);

      // Deduplicated record is immediately CONFIRMED
      const status = await mockRedis.get(`attachment:status:${deduplicated.attachmentId}`);
      expect(status).toBe('CONFIRMED');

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
      mockMinio.inspectObject.mockResolvedValueOnce({ size: 101, sha256: 'missing-hash' });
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
      expect(confirmed.fileKey).toContain('/attachments/verified/');
      expect(confirmed.fileKey).not.toBe(upload.fileKey);
      expect(s3Storage.has(upload.fileKey)).toBe(false);

      const status = await mockRedis.get(`attachment:status:${confirmed.id}`);
      expect(status).toBe('CONFIRMED');
    });

    it('rejects wrong content hash and removes the object so it cannot be downloaded or deduplicated', async () => {
      const dto: PresignUploadDto = {
        filename: 'tampered.pdf',
        fileSize: 500,
        mimeType: 'application/pdf',
        fileSha256: 'expected-hash',
        docId: 'doc-1',
      };
      const upload = await attachmentService.presignUpload('user-editor', dto);
      s3Storage.add(upload.fileKey);
      mockMinio.inspectObject.mockResolvedValueOnce({ size: 500, sha256: 'different-hash' });

      await expect(
        attachmentService.confirmUpload('user-editor', { attachmentId: upload.attachmentId }),
      ).rejects.toThrow('SHA-256');

      expect(attachmentDb.has(upload.attachmentId)).toBe(false);
      expect(s3Storage.has(upload.fileKey)).toBe(false);
      const retry = await attachmentService.presignUpload('user-editor', dto);
      expect(retry.isHitDeduplication).toBe(false);
    });

    it('promotes a valid legacy attachment before signing a download URL', async () => {
      const legacy = {
        id: 'legacy-confirmed',
        workspaceId: 'ws-1',
        docId: 'doc-1',
        filename: 'legacy.pdf',
        fileKey: 'workspaces/ws-1/attachments/legacy.pdf',
        fileSize: BigInt(500),
        mimeType: 'application/pdf',
        fileSha256: 'legacy-hash',
        createdBy: 'user-editor',
        createdAt: new Date(Date.now() - 2 * 60 * 1000),
      };
      attachmentDb.set(legacy.id, legacy);
      s3Storage.add(legacy.fileKey);
      redisStore.set(`attachment:status:${legacy.id}`, { value: 'CONFIRMED' });

      const result = await attachmentService.getDownloadUrl('user-editor', legacy.id);

      expect(legacy.fileKey).toContain('/attachments/verified/');
      expect(result.downloadUrl).toContain('/attachments/verified/');
      expect(s3Storage.has('workspaces/ws-1/attachments/legacy.pdf')).toBe(false);
      expect(mockMinio.copyObject).toHaveBeenCalledWith(
        'workspaces/ws-1/attachments/legacy.pdf',
        legacy.fileKey,
      );
      const duplicate = await attachmentService.presignUpload('user-editor', {
        filename: 'legacy-copy.pdf',
        fileSize: 500,
        mimeType: 'application/pdf',
        fileSha256: 'legacy-hash',
        docId: 'doc-1',
      });
      expect(duplicate.isHitDeduplication).toBe(true);
      expect(duplicate.fileKey).toBe(legacy.fileKey);
    });

    it('revokes a legacy attachment with a mismatched digest before download', async () => {
      const legacy = {
        id: 'legacy-tampered',
        workspaceId: 'ws-1',
        docId: 'doc-1',
        filename: 'legacy.pdf',
        fileKey: 'workspaces/ws-1/attachments/legacy-tampered.pdf',
        fileSize: BigInt(500),
        mimeType: 'application/pdf',
        fileSha256: 'expected-hash',
        createdBy: 'user-editor',
        createdAt: new Date(Date.now() - 2 * 60 * 1000),
      };
      attachmentDb.set(legacy.id, legacy);
      s3Storage.add(legacy.fileKey);
      mockMinio.inspectObject.mockResolvedValueOnce({ size: 500, sha256: 'wrong-hash' });

      await expect(attachmentService.getDownloadUrl('user-editor', legacy.id))
        .rejects.toThrow(NotFoundException);

      expect(attachmentDb.has(legacy.id)).toBe(false);
      expect(mockMinio.getPresignedGetUrl).not.toHaveBeenCalled();
      const replacement = await attachmentService.presignUpload('user-editor', {
        filename: 'replacement.pdf',
        fileSize: 500,
        mimeType: 'application/pdf',
        fileSha256: 'expected-hash',
        docId: 'doc-1',
      });
      expect(replacement.isHitDeduplication).toBe(false);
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
      expect(mockMinio.getPresignedGetUrl).toHaveBeenCalledWith(
        attachmentDb.get(upload.attachmentId).fileKey,
        600,
      );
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
  });

  describe('7. Attachment Deletion DELETE /api/v1/attachments/:attId with Deduplication Safety', () => {
    it('removes document attachment rows in the purge transaction and preserves shared objects', async () => {
      const tx = {
        attachment: {
          findMany: jest.fn(async () => [
            { id: 'purged-att', fileKey: 'shared-file' },
            { id: 'purged-att-2', fileKey: 'orphan-file' },
          ]),
          deleteMany: jest.fn(async () => ({ count: 2 })),
        },
      } as any;

      attachmentDb.set('live-shared-att', {
        id: 'live-shared-att',
        workspaceId: 'ws-1',
        docId: 'doc-1',
        fileKey: 'shared-file',
      });

      const keys = await attachmentService.deleteAttachmentsForDocuments(tx, ['doc-purge']);
      await attachmentService.cleanupPurgedFileKeys(keys);

      expect(tx.attachment.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['purged-att', 'purged-att-2'] } },
      });
      expect(keys).toEqual(['shared-file', 'orphan-file']);
      expect(mockMinio.deleteObject).toHaveBeenCalledTimes(1);
      expect(mockMinio.deleteObject).toHaveBeenCalledWith('orphan-file');
    });

    it('retries failed orphan-object cleanup on a later reconciliation pass', async () => {
      const staleObject = {
        fileKey: 'workspaces/ws-1/attachments/old.png',
        lastModified: new Date(Date.now() - 12 * 60 * 1000),
      };
      mockMinio.listObjects.mockResolvedValue([staleObject]);
      mockMinio.deleteObject
        .mockRejectedValueOnce(new Error('MinIO unavailable'))
        .mockResolvedValueOnce(undefined);

      await attachmentService.cleanupOrphanedStorageObjects();
      await attachmentService.cleanupOrphanedStorageObjects();

      expect(mockMinio.deleteObject).toHaveBeenCalledTimes(2);
      expect(mockMinio.deleteObject).toHaveBeenCalledWith(staleObject.fileKey);
    });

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
      const confirmedFileKey = attachmentDb.get(up1.attachmentId).fileKey;
      mockMinio.deleteObject.mockClear();

      // Second attachment (deduplicated)
      const up2 = await attachmentService.presignUpload('user-editor', {
        filename: 'photo2.jpg',
        fileSize: 5000,
        mimeType: 'image/jpeg',
        fileSha256: sha,
        docId: 'doc-1',
      });

      expect(confirmedFileKey).toBe(up2.fileKey);

      // Delete first attachment
      const del1 = await attachmentService.deleteAttachment('user-editor', up1.attachmentId);
      expect(del1.success).toBe(true);

      // Because up2 still references up1.fileKey, physical S3 deletion must NOT be called
      expect(mockMinio.deleteObject).not.toHaveBeenCalled();

      // Now delete the second (last) reference
      const del2 = await attachmentService.deleteAttachment('user-editor', up2.attachmentId);
      expect(del2.success).toBe(true);

      // Now that remaining count is 0, physical S3 deletion IS called!
      expect(mockMinio.deleteObject).toHaveBeenCalledWith(confirmedFileKey);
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

      // Legacy rows without a document association are restricted to workspace admins/owners.
      await expect(
        attachmentService.getDownloadUrl('user-viewer', wsUpload.attachmentId),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        attachmentService.getDownloadUrl('user-editor', wsUpload.attachmentId),
      ).rejects.toThrow(ForbiddenException);

      const dl = await attachmentService.getDownloadUrl('user-admin', wsUpload.attachmentId);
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
    it('streams an object to calculate its exact size and SHA-256 digest', async () => {
      const realMinioService = new MinioService({
        get: (key: string) => key === 'MINIO_BUCKET' ? 'syncnote-assets' : null,
      } as any);
      jest.spyOn(realMinioService.getClient(), 'getObject').mockResolvedValue(
        Readable.from([Buffer.from('hel'), Buffer.from('lo')]) as any,
      );

      await expect(realMinioService.inspectObject('test/hello.txt')).resolves.toEqual({
        size: 5,
        sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
      });
    });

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
    it('releases expired incomplete upload reservations and records the cleanup result', async () => {
      const expired = {
        id: 'expired-pending',
        workspaceId: 'ws-1',
        docId: 'doc-1',
        filename: 'interrupted.bin',
        fileKey: 'workspaces/ws-1/attachments/interrupted.bin',
        fileSize: BigInt(4096),
        mimeType: 'application/octet-stream',
        fileSha256: 'interrupted-sha',
        createdBy: 'user-editor',
        createdAt: new Date(Date.now() - 12 * 60 * 1000),
      };
      attachmentDb.set(expired.id, expired);
      redisStore.set(`attachment:status:${expired.id}`, { value: 'PENDING' });

      await attachmentService.cleanupExpiredPendingUploads();

      expect(attachmentDb.has(expired.id)).toBe(false);
      expect(await mockRedis.get(`attachment:status:${expired.id}`)).toBeNull();
      const cleanupLog = auditLogDb.find((log) => log.details.attachmentId === expired.id);
      expect(cleanupLog.action).toBe(AuditAction.ATTACHMENT_DELETE);
      expect(cleanupLog.details.cleanupReason).toBe('UPLOAD_EXPIRED_OR_INCOMPLETE');
      expect(cleanupLog.details.cleanupResult).toBe('OBJECT_DELETED');
    });

    it('keeps a stale reservation when object storage cannot be checked', async () => {
      const expired = {
        id: 'expired-storage-unavailable',
        workspaceId: 'ws-1',
        docId: 'doc-1',
        filename: 'maybe-uploaded.bin',
        fileKey: 'workspaces/ws-1/attachments/maybe-uploaded.bin',
        fileSize: BigInt(4096),
        mimeType: 'application/octet-stream',
        fileSha256: 'maybe-uploaded-sha',
        createdBy: 'user-editor',
        createdAt: new Date(Date.now() - 12 * 60 * 1000),
      };
      attachmentDb.set(expired.id, expired);
      mockMinio.inspectObject.mockRejectedValueOnce(new Error('MinIO unavailable'));

      await attachmentService.cleanupExpiredPendingUploads();

      expect(attachmentDb.has(expired.id)).toBe(true);
      expect(auditLogDb.some((log) => log.details.attachmentId === expired.id)).toBe(false);
    });

    it('promotes an expired reservation when the complete object is already present', async () => {
      const expired = {
        id: 'expired-upload-complete',
        workspaceId: 'ws-1',
        docId: 'doc-1',
        filename: 'uploaded.bin',
        fileKey: 'workspaces/ws-1/attachments/uploaded.bin',
        fileSize: BigInt(4096),
        mimeType: 'application/octet-stream',
        fileSha256: 'uploaded-sha',
        createdBy: 'user-editor',
        createdAt: new Date(Date.now() - 12 * 60 * 1000),
      };
      attachmentDb.set(expired.id, expired);
      s3Storage.add(expired.fileKey);
      redisStore.set(`attachment:status:${expired.id}`, { value: 'PENDING' });

      await attachmentService.cleanupExpiredPendingUploads();

      expect(attachmentDb.has(expired.id)).toBe(true);
      expect(await mockRedis.get(`attachment:status:${expired.id}`)).toBe('CONFIRMED');
    });

    it('does not rehash a verified immutable object during every maintenance pass', async () => {
      const confirmed = {
        id: 'confirmed-verified',
        workspaceId: 'ws-1',
        docId: 'doc-1',
        filename: 'verified.bin',
        fileKey: 'workspaces/ws-1/attachments/verified/verified.bin',
        fileSize: BigInt(4096),
        mimeType: 'application/octet-stream',
        fileSha256: 'verified-sha',
        createdBy: 'user-editor',
        createdAt: new Date(Date.now() - 12 * 60 * 1000),
      };
      attachmentDb.set(confirmed.id, confirmed);
      redisStore.set(`attachment:status:${confirmed.id}`, { value: 'CONFIRMED' });
      redisStore.set(`attachment:integrity:${confirmed.id}`, { value: 'VERIFIED' });
      mockMinio.inspectObject.mockClear();

      await attachmentService.cleanupExpiredPendingUploads();

      expect(mockMinio.inspectObject).not.toHaveBeenCalled();
      expect(attachmentDb.has(confirmed.id)).toBe(true);
    });

    it('abandoned uploads (whose Redis PENDING status expired) never hit deduplication and never appear in document attachments list', async () => {
      // 1. User starts presign upload
      const abandoned = await attachmentService.presignUpload('user-editor', {
        filename: 'abandoned-file.pdf',
        fileSize: 4096,
        mimeType: 'application/pdf',
        fileSha256: 'abandoned-hash-999',
        docId: 'doc-1',
      });

      // 2. Simulate 10 minutes passing: the Redis PENDING key expires (status becomes null)
      redisStore.delete(`attachment:status:${abandoned.attachmentId}`);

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
  });
});

