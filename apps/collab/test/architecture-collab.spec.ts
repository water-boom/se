import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { DocPermission } from '@syncnote/shared';
import {
  checkDocAccess,
  createCollabServer,
  setCustomPermissionChecker,
  setCustomSessionChecker,
  setPrismaClient,
} from '../src/index.js';
import { CollaborationControl } from '../src/control.js';
import { astToMarkdown, yDocToProseMirrorAstAndMd } from '../src/serializer.js';

afterEach(() => {
  setCustomPermissionChecker(null);
  setCustomSessionChecker(null);
});

describe('Collab architectural invariants regression suite', () => {
  it('blocks share tokens on restricted documents and restricted-ancestor descendants', async () => {
    setPrismaClient({
      documentShare: {
        findUnique: async ({ where }: any) => ({
          docId: where.shareToken === 'tk_child' ? 'doc-child' : 'doc-restricted',
          shareToken: where.shareToken,
          permission: 'READ',
          allowExport: true,
          expiresAt: null,
          document:
            where.shareToken === 'tk_child'
              ? {
                  id: 'doc-child',
                  workspaceId: 'ws-1',
                  treePath: '/folder-secret/doc-child/',
                  isDeleted: false,
                  isRestricted: false,
                }
              : {
                  id: 'doc-restricted',
                  workspaceId: 'ws-1',
                  treePath: '/doc-restricted/',
                  isDeleted: false,
                  isRestricted: true,
                },
        }),
      },
      document: {
        findMany: async ({ where }: any) =>
          where.id?.in?.includes('folder-secret')
            ? [{ id: 'folder-secret', workspaceId: 'ws-1', isRestricted: true, createdBy: 'alice' }]
            : [],
      },
    });

    expect(
      await checkDocAccess('doc-restricted', undefined, {
        docId: 'doc-restricted',
        shareToken: 'tk_direct',
        permission: 'READ',
        allowExport: true,
      }),
    ).toBe(DocPermission.NONE);

    expect(
      await checkDocAccess('doc-child', undefined, {
        docId: 'doc-child',
        shareToken: 'tk_child',
        permission: 'READ',
        allowExport: true,
      }),
    ).toBe(DocPermission.NONE);
  });

  it('strips expiring presigned image URLs while keeping attachmentId and formatting links/multiline blockquotes', () => {
    const ydoc = new Y.Doc();
    const fragment = ydoc.getXmlFragment('default');
    const img = new Y.XmlElement('image');
    img.setAttribute('attachmentId', 'att-999');
    img.setAttribute('src', 'http://localhost:9000/syncnote-assets/a.png?X-Amz-Signature=deadbeef');
    img.setAttribute('alt', '架构图');
    fragment.insert(0, [img]);

    const { ast, md } = yDocToProseMirrorAstAndMd(ydoc);
    expect(ast.content[0].attrs.attachmentId).toBe('att-999');
    expect(ast.content[0].attrs.src).toBeUndefined();
    expect(md).toBe('![架构图](attachment://att-999)');

    const quoteMd = astToMarkdown({
      type: 'blockquote',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'line one' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'line two' }] },
      ],
    });
    expect(quoteMd).toBe('> line one\n> line two');

    const linkMd = astToMarkdown({
      type: 'text',
      text: 'Noter Docs',
      marks: [{ type: 'link', attrs: { href: 'https://intranet.local/guide(v1)' } }],
    });
    expect(linkMd).toBe('[Noter Docs](https://intranet.local/guide%28v1%29)');
  });

  it('configures stopOnSignals=false and mirrors savedStates to shared Redis across replicas', async () => {
    const redisKv = new Map<string, string>();
    const fakeRedis: any = {
      status: 'ready',
      set: vi.fn(async (key: string, val: string) => {
        redisKv.set(key, val);
        return 'OK';
      }),
      get: vi.fn(async (key: string) => redisKv.get(key) ?? null),
      del: vi.fn(async (key: string) => {
        redisKv.delete(key);
        return 1;
      }),
    };

    const server = createCollabServer(
      0,
      {
        loadDocument: async () => new Y.Doc(),
        saveDocument: async () => undefined,
      },
      fakeRedis,
    );

    expect(server.configuration.stopOnSignals).toBe(false);

    const doc = Object.assign(new Y.Doc(), { broadcastStateless: vi.fn() });
    await server.configuration.onStoreDocument!({ documentName: 'doc-shared-cache', document: doc } as any);
    expect(redisKv.has('collab:saved_state:doc-shared-cache')).toBe(true);

    const sendStateless = vi.fn();
    await server.configuration.connected!({
      documentName: 'doc-shared-cache',
      connectionInstance: { sendStateless },
    } as any);
    expect(sendStateless).toHaveBeenCalledWith(redisKv.get('collab:saved_state:doc-shared-cache'));
    doc.destroy();
  });

  it('calls instance.unloadDocument on channel:doc:reset and emits DOCUMENT_LOCK_REJECTED on lock transition', async () => {
    setCustomPermissionChecker(async () => DocPermission.EDIT);
    setCustomSessionChecker(async () => true);

    let locked = false;
    const prismaMock = {
      document: {
        findUnique: vi.fn(async () => ({ isLocked: locked, isDeleted: false })),
      },
    };
    const connection = {
      context: { user: { id: 'u1' }, sessionPayload: { sub: 'u1' }, permission: DocPermission.EDIT },
      readOnly: false,
      sendStateless: vi.fn(),
      close: vi.fn(),
    };
    const doc = {
      name: 'doc-r',
      getConnections: () => [connection],
      broadcastStateless: vi.fn(),
    };
    const unloadDocument = vi.fn(async () => {});
    const instance = { documents: new Map([['doc-r', doc]]), unloadDocument };
    const control = new CollaborationControl(() => prismaMock);

    locked = true;
    await control.handleEvent(instance, 'channel:doc:lock', JSON.stringify({ docId: 'doc-r' }));
    expect(connection.readOnly).toBe(true);
    expect(connection.sendStateless).toHaveBeenCalledWith(
      JSON.stringify({ type: 'DOCUMENT_LOCK_REJECTED', docId: 'doc-r' }),
    );

    await control.handleEvent(instance, 'channel:doc:reset', JSON.stringify({ docId: 'doc-r' }));
    expect(unloadDocument).toHaveBeenCalledWith(doc);
    expect(connection.close).toHaveBeenCalledWith({
      code: 4409,
      reason: 'Document restored; reload required',
    });
  });
});
