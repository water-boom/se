import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { UserRole } from '@syncnote/shared';
import { createHash, randomUUID } from 'crypto';
import { Readable } from 'stream';
import { PrismaService } from '../../prisma/prisma.service';
import { MinioService } from '../attachment/minio.service';
import { SearchService } from '../search/search.service';
import libraries = require('./libraries.json');

interface Body {
  title: string;
  contentMd: string;
  contentAst: Prisma.InputJsonObject;
}

interface Library {
  key: string;
  name: string;
  icon: string;
  tags: { name: string; color: string }[];
  templates: Prisma.WorkspaceTemplateCreateManyInput[];
  docs: (Body & {
    key: string;
    parentId: string | null;
    rank: string;
    icon: string | null;
    isLocked: boolean;
    isRestricted: boolean;
    lockReason: string | null;
    tags: string[];
    versions: (Partial<Body> & { note: string })[];
    discussions: { question: string; reply: string; resolved: boolean }[];
    attachment?: { filename: string; content: string };
  })[];
}

// Allocate all IDs before resolving references, including links across spaces and old snapshots.
export function prepareStarter(ownerId: string) {
  const ids = new Map<string, string>();
  for (const ws of libraries) {
    ids.set(ws.key, randomUUID());
    for (const doc of ws.docs) ids.set(doc.key, randomUUID());
  }
  const resolved: Library[] = JSON.parse(
    JSON.stringify(libraries).replace(/\{\{([\w-]+)\}\}/g, (_, key) => {
      const id = ids.get(key);
      if (!id) throw new Error('未知示例引用 ' + key);
      return id;
    }),
  );
  const workspaces: Prisma.WorkspaceCreateManyInput[] = [];
  const members: Prisma.WorkspaceMemberCreateManyInput[] = [];
  const tags: Prisma.TagCreateManyInput[] = [];
  const relations: Prisma.RelDocumentTagCreateManyInput[] = [];
  const documents: Prisma.DocumentCreateManyInput[] = [];
  const versions: Prisma.DocumentVersionCreateManyInput[] = [];
  const comments: Prisma.CommentCreateManyInput[] = [];
  const templates: Prisma.WorkspaceTemplateCreateManyInput[] = [];
  const files: { data: Prisma.AttachmentCreateManyInput; bytes: Buffer }[] = [];
  for (const ws of resolved) {
    const workspaceId = ids.get(ws.key)!;
    workspaces.push({
      id: workspaceId,
      name: ws.name,
      icon: ws.icon,
      ownerId,
      slug: 'seed-' + ws.key + '-' + ownerId,
    });
    members.push({ workspaceId, userId: ownerId, role: UserRole.OWNER });
    const tagIds = new Map<string, string>();
    for (const tag of ws.tags) {
      const id = randomUUID();
      tags.push({ ...tag, id, workspaceId });
      tagIds.set(tag.name, id);
    }
    const paths = new Map<string, string>();
    for (const doc of ws.docs) {
      const id = ids.get(doc.key)!;
      const {
        parentId,
        rank,
        icon,
        isLocked,
        isRestricted,
        lockReason,
        title,
        contentAst,
        contentMd,
      } = doc;
      const parent = parentId ? paths.get(parentId) : '/';
      if (!parent) throw new Error('示例父页缺失 ' + title);
      const treePath = parent + id + '/';
      paths.set(id, treePath);
      const body = { title, contentAst, contentMd };
      documents.push({
        id,
        workspaceId,
        parentId,
        rank,
        treePath,
        icon,
        isLocked,
        isRestricted,
        lockReason,
        lockedBy: isLocked ? ownerId : null,
        lockedAt: isLocked ? new Date() : null,
        createdBy: ownerId,
        currentVersion: doc.versions.length,
        ...body,
      });
      doc.versions.forEach(({ note, ...snapshot }, index) => {
        versions.push({
          docId: id,
          versionNum: index + 1,
          authorId: ownerId,
          changeNote: note,
          ...body,
          ...snapshot,
        });
      });
      for (const name of doc.tags)
        relations.push({ docId: id, tagId: tagIds.get(name)! });
      for (const thread of doc.discussions) {
        const root = randomUUID();
        const base = { docId: id, authorId: ownerId };
        comments.push(
          {
            ...base,
            id: root,
            content: '【示例提问】' + thread.question,
            isResolved: thread.resolved,
          },
          { ...base, parentId: root, content: '【示例回复】' + thread.reply },
        );
      }
      if (doc.attachment) {
        const bytes = Buffer.from(doc.attachment.content);
        files.push({
          bytes,
          data: {
            workspaceId,
            docId: id,
            createdBy: ownerId,
            filename: doc.attachment.filename,
            fileKey: 'workspaces/' + workspaceId + '/attachments/starter.txt',
            mimeType: 'text/plain',
            fileSize: bytes.length,
            fileSha256: createHash('sha256').update(bytes).digest('hex'),
          },
        });
      }
    }
    for (const template of ws.templates)
      templates.push({ ...template, workspaceId, createdBy: ownerId });
  }
  return {
    workspaces,
    members,
    tags,
    relations,
    documents,
    versions,
    comments,
    templates,
    files,
  };
}

@Injectable()
export class StarterService {
  private readonly logger = new Logger(StarterService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly minio: MinioService,
    private readonly search: SearchService,
    private readonly config: ConfigService,
  ) {}

  async onRegistration(userId: string) {
    if (
      process.env.NODE_ENV === 'test' ||
      this.config.get('SEED_STARTER_WORKSPACES') === 'false'
    )
      return;
    try {
      await this.install(userId);
    } catch (error) {
      this.logger.warn(
        '示例初始化失败，可通过 db:starter 重试。' + (error as Error).message,
      );
    }
  }

  async install(ownerId: string) {
    const seed = prepareStarter(ownerId);
    const exists = await this.prisma.workspace.findFirst({
      where: {
        ownerId,
        OR: [
          { name: { in: seed.workspaces.map((w) => w.name) } },
          { slug: { in: seed.workspaces.map((w) => w.slug) } },
        ],
      },
      select: { id: true },
    });
    if (exists) return false;
    // Unique object keys per attempt. Concurrent imports also contend on unique workspace slugs.
    const uploaded: string[] = [];
    try {
      for (const { data, bytes } of seed.files) {
        await this.minio.putObjectStream(
          data.fileKey,
          Readable.from(bytes),
          bytes.length,
          data.mimeType,
        );
        uploaded.push(data.fileKey);
        const info = await this.minio.inspectObject(data.fileKey);
        if (info?.sha256 !== data.fileSha256 || info.size !== bytes.length)
          throw new Error('示例附件校验失败');
      }
      const db = this.prisma;
      await db.$transaction([
        db.workspace.createMany({ data: seed.workspaces }),
        db.workspaceMember.createMany({ data: seed.members }),
        db.tag.createMany({ data: seed.tags }),
        db.document.createMany({ data: seed.documents }),
        db.relDocumentTag.createMany({ data: seed.relations }),
        db.documentVersion.createMany({ data: seed.versions }),
        db.comment.createMany({ data: seed.comments }),
        db.workspaceTemplate.createMany({ data: seed.templates }),
        db.attachment.createMany({ data: seed.files.map((f) => f.data) }),
      ]);
    } catch (error) {
      for (const key of uploaded) await this.minio.deleteObject(key);
      throw error;
    }
    await this.search
      .syncDocuments(seed.documents.map((d) => d.id!))
      .catch(() => this.logger.warn('示例已创建，搜索索引同步失败'));
    return true;
  }
}
