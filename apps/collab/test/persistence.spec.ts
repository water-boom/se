import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as Y from 'yjs';
import {
  yDocToProseMirrorAstAndMd,
  astToMarkdown,
  proseMirrorAstToYDoc,
} from '../src/serializer.js';
import { PersistenceManager } from '../src/persistence.js';
import { setPrismaClient } from '../src/auth.js';

describe('Task-15: 2s Debounced Persistence & ProseMirror AST/Markdown Serialization (persistence.spec.ts)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('ProseMirror AST and Markdown Serialization', () => {
    it('preserves formula source through Yjs synchronization and Markdown serialization', () => {
      const source = '质能关系 $E=mc^2$ 和 $$\\frac{a}{b}$$';
      const first = new Y.Doc();
      const paragraph = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, source);
      paragraph.insert(0, [text]);
      first.getXmlFragment('default').insert(0, [paragraph]);

      const second = new Y.Doc();
      Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
      expect(yDocToProseMirrorAstAndMd(second).md).toBe(source);
    });

    it('should serialize basic paragraph with bold/italic text', () => {
      const ydoc = new Y.Doc();
      const fragment = ydoc.getXmlFragment('default');

      const p = new Y.XmlElement('paragraph');
      const textNode = new Y.XmlText();
      textNode.insert(0, 'Hello ');
      textNode.insert(6, 'World', { bold: true });
      p.insert(0, [textNode]);
      fragment.insert(0, [p]);

      const { ast, md } = yDocToProseMirrorAstAndMd(ydoc);

      expect(ast.type).toBe('doc');
      expect(ast.content[0].type).toBe('paragraph');
      expect(ast.content[0].content).toHaveLength(2);
      expect(ast.content[0].content[0].text).toBe('Hello ');
      expect(ast.content[0].content[1].text).toBe('World');
      expect(ast.content[0].content[1].marks[0].type).toBe('bold');

      expect(md).toBe('Hello **World**');
    });

    it('should serialize headings and lists properly', () => {
      const ydoc = new Y.Doc();
      const fragment = ydoc.getXmlFragment('default');

      // Heading level 2
      const h2 = new Y.XmlElement('heading');
      h2.setAttribute('level', 2 as any);
      const h2Text = new Y.XmlText();
      h2Text.insert(0, 'Section Title');
      h2.insert(0, [h2Text]);

      // Bullet List
      const bulletList = new Y.XmlElement('bulletList');
      const item1 = new Y.XmlElement('listItem');
      const item1Text = new Y.XmlText();
      item1Text.insert(0, 'First item');
      item1.insert(0, [item1Text]);

      const item2 = new Y.XmlElement('listItem');
      const item2Text = new Y.XmlText();
      item2Text.insert(0, 'Second item');
      item2.insert(0, [item2Text]);

      bulletList.insert(0, [item1, item2]);

      fragment.insert(0, [h2, bulletList]);

      const { ast, md } = yDocToProseMirrorAstAndMd(ydoc);

      expect(ast.content[0].type).toBe('heading');
      expect(ast.content[0].attrs.level).toBe(2);
      expect(ast.content[1].type).toBe('bulletList');

      expect(md).toContain('## Section Title');
      expect(md).toContain('- First item');
      expect(md).toContain('- Second item');
    });

    it('should fallback gracefully to plain text content if Y.Text was used', () => {
      const ydoc = new Y.Doc();
      const text = ydoc.getText('content');
      text.insert(0, 'Plain line 1\nPlain line 2');

      const { ast, md } = yDocToProseMirrorAstAndMd(ydoc);

      expect(ast.type).toBe('doc');
      expect(ast.content).toHaveLength(2);
      expect(ast.content[0].content[0].text).toBe('Plain line 1');
      expect(ast.content[1].content[0].text).toBe('Plain line 2');
      expect(md).toBe('Plain line 1\nPlain line 2');
    });
  });

  describe('2-Second Debounced Persistence & Redis Signal', () => {
    it('flushes admitted edits on shutdown after a document locks', async () => {
      const update = vi.fn();
      const upsert = vi.fn();
      setPrismaClient({ $transaction: (work: any) => work({
        $queryRaw: async () => [{ is_deleted: false, is_locked: true, collab_revision: null }],
        document: { update },
        documentCollabState: { upsert },
      }) });
      const manager = new PersistenceManager();
      manager.setRedisClient(null);
      const doc = proseMirrorAstToYDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Accepted draft' }] }] });
      try {
        manager.recordAcceptedState(doc);
        await manager.flushNow('locked-doc', doc);
        expect(update).toHaveBeenCalledWith({ where: { id: 'locked-doc' }, data: expect.objectContaining({ contentMd: 'Accepted draft' }) });
        expect(upsert).toHaveBeenCalledOnce();
        await manager.flushNow('locked-doc', doc);
        expect(update).toHaveBeenCalledOnce();
      } finally {
        doc.destroy();
        manager.cleanup();
      }
    });
    it('should debounce rapid consecutive edits and persist only once 2 seconds after the last edit', async () => {
      const updatedDocs: any[] = [];
      const mockPrisma = {
        $transaction: async (cb: any) => {
          return cb({
            $queryRaw: async () => [{ is_deleted: false, is_locked: false, collab_revision: null }],
            document: {
              update: async (args: any) => {
                updatedDocs.push(args);
                return args;
              },
            },
            documentCollabState: {
              upsert: async () => ({}),
            },
          });
        },
      };

      setPrismaClient(mockPrisma);

      const publishedMessages: any[] = [];
      const mockRedis = {
        status: 'ready',
        publish: async (channel: string, msg: string) => {
          publishedMessages.push({ channel, msg: JSON.parse(msg) });
        },
      };

      const manager = new PersistenceManager({ debounceMs: 2000 });
      manager.setRedisClient(mockRedis);

      const docId = 'doc-debounce-test-1';
      const ydoc = new Y.Doc();
      const text = ydoc.getText('content');

      // T = 0ms: First keystroke "H"
      text.insert(0, 'H');
      manager.handleDocumentChange(docId, ydoc);

      // Advance 500ms (T = 500ms): Second keystroke "e"
      vi.advanceTimersByTime(500);
      text.insert(1, 'e');
      manager.handleDocumentChange(docId, ydoc);
      expect(updatedDocs).toHaveLength(0);

      // Advance 500ms (T = 1000ms): Third keystroke "l"
      vi.advanceTimersByTime(500);
      text.insert(2, 'l');
      manager.handleDocumentChange(docId, ydoc);
      expect(updatedDocs).toHaveLength(0);

      // Advance 500ms (T = 1500ms): Fourth keystroke "l"
      vi.advanceTimersByTime(500);
      text.insert(3, 'l');
      manager.handleDocumentChange(docId, ydoc);
      expect(updatedDocs).toHaveLength(0);

      // Advance 500ms (T = 2000ms): Fifth keystroke "o"
      vi.advanceTimersByTime(500);
      text.insert(4, 'o');
      manager.handleDocumentChange(docId, ydoc);
      expect(updatedDocs).toHaveLength(0);

      // Advance 1900ms (T = 3900ms): 1.9s since last keystroke (less than 2s debounce)
      vi.advanceTimersByTime(1900);
      expect(updatedDocs).toHaveLength(0);
      expect(publishedMessages).toHaveLength(0);

      // Advance remaining 100ms (T = 4000ms): exactly 2s since last keystroke!
      await vi.advanceTimersByTimeAsync(100);

      // Database should be persisted exactly once
      expect(updatedDocs).toHaveLength(1);
      expect(updatedDocs[0].where.id).toBe(docId);
      expect(updatedDocs[0].data.contentMd).toBe('Hello');
      expect(updatedDocs[0].data.contentAst.type).toBe('doc');

      // Redis event should be published
      expect(publishedMessages).toHaveLength(1);
      expect(publishedMessages[0].channel).toBe('channel:doc:index');
      expect(publishedMessages[0].msg.docId).toBe(docId);

      manager.cleanup();
    });
  });

  describe('Persisted document restoration & split collabState table', () => {
    it('does not let a queued pre-restore save overwrite the restored revision', async () => {
      const update = vi.fn();
      setPrismaClient({
        $transaction: async (cb: any) =>
          cb({
            $queryRaw: async () => [
              { is_deleted: false, is_locked: false, collab_revision: 'new-revision' },
            ],
            document: { update },
          }),
      });
      const manager = new PersistenceManager();
      manager.setRedisClient(null);
      await manager.saveDocument('doc-1', new Y.Doc());
      expect(update).not.toHaveBeenCalled();
      manager.cleanup();
    });

    it('skips overwriting frozen documents during persistence', async () => {
      const update = vi.fn();
      setPrismaClient({
        $transaction: async (cb: any) =>
          cb({
            $queryRaw: async () => [{ is_deleted: false, is_locked: true, collab_revision: null }],
            document: { update },
          }),
      });
      const manager = new PersistenceManager();
      manager.setRedisClient(null);
      await manager.saveDocument('doc-1', new Y.Doc());
      expect(update).not.toHaveBeenCalled();
      manager.cleanup();
    });

    it('restores the Yjs identity from documentCollabState without polluting contentAst', async () => {
      let storedDoc: any;
      let storedCollab: any;
      setPrismaClient({
        document: {
          findUnique: async () => ({
            ...storedDoc,
            isDeleted: false,
            collabState: storedCollab,
          }),
        },
        $transaction: async (cb: any) =>
          cb({
            $queryRaw: async () => [
              {
                is_deleted: false,
                is_locked: false,
                collab_revision: storedCollab?.collabRevision ?? null,
              },
            ],
            document: {
              update: async ({ data }: any) => {
                storedDoc = data;
              },
            },
            documentCollabState: {
              upsert: async ({ create, update }: any) => {
                storedCollab = { ...(storedCollab || create), ...update };
              },
            },
          }),
      });
      const manager = new PersistenceManager();
      manager.setRedisClient(null);
      const original = new Y.Doc();
      const paragraph = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      original.getXmlFragment('default').insert(0, [paragraph]);
      paragraph.insert(0, [text]);
      text.insert(0, '原始内容');

      const offline = new Y.Doc();
      Y.applyUpdate(offline, Y.encodeStateAsUpdate(original));
      await manager.saveDocument('doc-1', original);
      expect(storedDoc.contentAst._syncnoteYjsState).toBeUndefined();
      expect(storedCollab.yjsState).toBeInstanceOf(Buffer);

      const restored = await manager.loadDocument('doc-1');
      expect(yDocToProseMirrorAstAndMd(restored).md).toBe('原始内容');

      const offlineText = (offline.getXmlFragment('default').get(0) as Y.XmlElement).get(0) as Y.XmlText;
      offlineText.insert(offlineText.length, '（离线修改）');
      Y.applyUpdate(restored, Y.encodeStateAsUpdate(offline));
      expect(yDocToProseMirrorAstAndMd(restored).md).toBe('原始内容（离线修改）');
      manager.cleanup();
    });

    it('serializes GFM tables and taskList items to Markdown cleanly', () => {
      const md = astToMarkdown({
        type: 'doc',
        content: [
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: true },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: '完成权限重构' }] }],
              },
              {
                type: 'taskItem',
                attrs: { checked: false },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: '补充单元测试' }] }],
              },
            ],
          },
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: '角色' }] }] },
                  { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: '权限' }] }] },
                ],
              },
              {
                type: 'tableRow',
                content: [
                  { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'EDITOR' }] }] },
                  { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '可编辑' }] }] },
                ],
              },
            ],
          },
        ],
      });
      expect(md).toContain('- [x] 完成权限重构');
      expect(md).toContain('- [ ] 补充单元测试');
      expect(md).toContain('| 角色 | 权限 |');
      expect(md).toContain('| EDITOR | 可编辑 |');
    });

    it('reconstructs legacy AST with formatting and attributes', async () => {
      const ast = { type: 'doc', content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '标题' }] },
        { type: 'paragraph', content: [
          { type: 'text', text: '普通' },
          { type: 'text', text: '加粗', marks: [{ type: 'bold' }] },
        ] },
      ] };
      const document = { findUnique: async () => ({ contentAst: ast, contentMd: '旧内容', isDeleted: false }) };
      setPrismaClient({
        document,
        $transaction: (work: any) => work({
          document,
          $queryRaw: async () => [{ id: 'legacy-doc' }],
          $executeRaw: async () => 1,
        }),
      });
      const manager = new PersistenceManager();
      const restored = await manager.loadDocument('legacy-doc');
      expect(yDocToProseMirrorAstAndMd(restored).ast).toEqual(ast);
      manager.cleanup();
    });

    it('fails closed when stored data cannot be restored', async () => {
      setPrismaClient({ document: { findUnique: async () => ({ contentAst: { type: 'doc', content: [] }, contentMd: '不能丢失', isDeleted: false }) } });
      const manager = new PersistenceManager();
      await expect(manager.loadDocument('broken-doc')).rejects.toThrow('no recoverable AST');
      manager.cleanup();
    });

    it('reports database write failures to its caller', async () => {
      setPrismaClient({ $transaction: async () => { throw new Error('database unavailable'); } });
      const manager = new PersistenceManager();
      await expect(manager.saveDocument('doc-1', new Y.Doc())).rejects.toThrow('database unavailable');
      manager.cleanup();
    });

    it('writes snapshots in order when an earlier database write is slow', async () => {
      const written: string[] = [];
      let finishFirst!: () => void;
      const firstWrite = new Promise<void>((resolve) => { finishFirst = resolve; });
      setPrismaClient({
        $transaction: async (cb: any) =>
          cb({
            $queryRaw: async () => [{ is_deleted: false, is_locked: false, collab_revision: null }],
            document: {
              update: async ({ data }: any) => {
                if (data.contentMd === 'first') await firstWrite;
                written.push(data.contentMd);
              },
            },
          }),
      });
      const manager = new PersistenceManager();
      manager.setRedisClient(null);
      const ydoc = new Y.Doc();
      const text = ydoc.getText('content');
      text.insert(0, 'first');
      const first = manager.saveDocument('doc-1', ydoc);
      text.delete(0, text.length);
      text.insert(0, 'second');
      const second = manager.saveDocument('doc-1', ydoc);
      finishFirst();
      await Promise.all([first, second]);
      expect(written).toEqual(['first', 'second']);
      manager.cleanup();
    });
  });
});
