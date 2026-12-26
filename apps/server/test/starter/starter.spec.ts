import { randomUUID } from 'crypto';
import {
  prepareStarter,
  StarterService,
} from '../../src/modules/starter/starter.service';

describe('starter libraries', () => {
  it('isolates copies and resolves links, hierarchy and history within each copy', () => {
    const owner = randomUUID();
    const seed = prepareStarter(owner);
    const other = prepareStarter(randomUUID());
    expect(
      seed.workspaces.map(
        (w) => seed.documents.filter((d) => d.workspaceId === w.id).length,
      ),
    ).toEqual([8, 9, 13]);
    expect(
      seed.members.every((m) => m.userId === owner && m.role === 'OWNER'),
    ).toBe(true);
    expect(
      seed.documents.some((d) => other.documents.some((o) => o.id === d.id)),
    ).toBe(false);
    expect(seed.versions).toHaveLength(59);
    expect(seed.tags).toHaveLength(48);
    expect(seed.comments).toHaveLength(18);
    expect(seed.documents.filter((d) => d.isLocked)).toHaveLength(1);
    expect(seed.documents.filter((d) => d.isRestricted)).toHaveLength(1);
    expect(seed.files[0].bytes.length).toBe(351);
    expect(seed.templates[0].sourceDocumentId).toBe(
      seed.documents.find((d) => d.title?.startsWith('签到值班单'))?.id,
    );
    for (const doc of seed.documents) {
      const parent = seed.documents.find((d) => d.id === doc.parentId);
      if (doc.parentId) expect(parent?.workspaceId).toBe(doc.workspaceId);
      expect(doc.treePath).toBe((parent?.treePath || '/') + doc.id + '/');
      const history = seed.versions.filter((v) => v.docId === doc.id);
      expect(history).toHaveLength(doc.currentVersion!);
      expect(history.at(-1)?.contentAst).toEqual(doc.contentAst);
    }
    const json = JSON.stringify([
      seed.documents,
      seed.versions,
      seed.templates,
    ]);
    expect(json).not.toContain('{{');
    const links = [
      ...json.matchAll(/workspaceId=([a-f0-9-]+)&docId=([a-f0-9-]+)/g),
    ];
    expect(links.length).toBeGreaterThan(100);
    for (const [, ws, id] of links)
      expect(seed.documents.find((d) => d.id === id)?.workspaceId).toBe(ws);
  });

  it('skips an existing set without uploading or changing anything', async () => {
    const minio = { putObjectStream: jest.fn() };
    const prisma = {
      workspace: { findFirst: async () => ({ id: 'existing' }) },
    };
    const service = new StarterService(
      prisma as any,
      minio as any,
      {} as any,
      {} as any,
    );
    await expect(service.install(randomUUID())).resolves.toBe(false);
    expect(minio.putObjectStream).not.toHaveBeenCalled();
  });

  it('removes the new object and stops before committing a corrupt attachment', async () => {
    const minio = {
      putObjectStream: jest.fn(),
      inspectObject: async () => null,
      deleteObject: jest.fn(),
    };
    const prisma = {
      workspace: { findFirst: async () => null },
      $transaction: jest.fn(),
    };
    const service = new StarterService(
      prisma as any,
      minio as any,
      {} as any,
      {} as any,
    );
    await expect(service.install(randomUUID())).rejects.toThrow(
      '示例附件校验失败',
    );
    expect(minio.deleteObject).toHaveBeenCalledWith(
      minio.putObjectStream.mock.calls[0][0],
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
