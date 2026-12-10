import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { ApiClient, ApiRequestError, apiClient, API_BASE_URL } from '../src/services/apiClient';
import {
  resolveApiAssetUrl,
  resolveApiBaseUrl,
  resolveCollabWsUrl,
} from '../src/config/endpoints';
import { copyTextToClipboard } from '../src/lib/clipboard';
import { formatApiErrorMessage, normalizeServerErrorMessage } from '../src/lib/errorMessage';
import { markdownToHtml } from '../src/components/Editor/markdownToHtml';
import { CommentMark } from '../src/components/Editor/extensions/CommentExtension';
import {
  resolveAttachmentUrl,
  clearAttachmentUrlCache,
  isExpiringPresignedImageUrl,
} from '../src/services/attachmentUrlCache';
import { kbStore } from '../src/services/knowledgeBaseStore';
import { DocPermission } from '@syncnote/shared';

function createJsonResponse(body: any, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null),
    },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe('Step 5 Architectural Invariants (@syncnote/web)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearAttachmentUrlCache();
    kbStore.suspendUser();
    apiClient.clearSession();
    kbStore.clearError();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    clearAttachmentUrlCache();
    kbStore.suspendUser();
    apiClient.clearSession();
    kbStore.clearError();
  });

  describe('markdownToHtml security & fidelity', () => {
    it('escapes raw HTML tags and strips dangerous URL schemes in links and images', () => {
      const md = [
        '<script>alert(1)</script>',
        '<img src=x onerror="alert(2)">',
        '[Click me](javascript:alert(3))',
        '![Bad](data:text/html,<script>alert(4)</script>)',
      ].join('\n\n');

      const html = markdownToHtml(md);
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('<img src=x');
      expect(html).not.toContain('javascript:alert(3)');
      expect(html).not.toContain('data:text/html');
      expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(html).toContain('&lt;img src=x onerror="alert(2)"&gt;');
      expect(html).toContain('<a href="#" rel="noopener noreferrer">Click me</a>');
      expect(html).toContain('<img src="#" alt="Bad"');
    });

    it('permits safe attachment:// URLs, base64 images, and escapes attribute special chars', () => {
      const md = [
        '![Diagram "v1" & [draft]](attachment://att-900)',
        '![Inline](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA)',
      ].join('\n\n');

      const html = markdownToHtml(md);
      expect(html).toContain('src="attachment://att-900"');
      expect(html).toContain('alt="Diagram &quot;v1&quot; &amp; [draft]"');
      expect(html).toContain('src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA"');
    });
  });

  describe('ApiClient session & refresh flow', () => {
    it('resolves same-origin endpoints for LAN/reverse-proxy deployments and keeps explicit overrides', () => {
      expect(API_BASE_URL).toBe('http://localhost:3000/api/v1');
      expect(resolveApiBaseUrl('', { location: { protocol: 'http:', host: '192.168.1.25:5173' } })).toBe(
        '/api/v1',
      );
      expect(resolveCollabWsUrl('', { location: { protocol: 'http:', host: '192.168.1.25:5173' } })).toBe(
        'ws://192.168.1.25:5173/collab',
      );
      expect(resolveCollabWsUrl('/collab', { location: { protocol: 'https:', host: 'docs.company.local:8443' } })).toBe(
        'wss://docs.company.local:8443/collab',
      );
      expect(
        resolveApiAssetUrl('/api/v1/attachments/att-1/content?ticket=abc', '/api/v1'),
      ).toBe('/api/v1/attachments/att-1/content?ticket=abc');
      expect(
        resolveApiAssetUrl(
          '/api/v1/attachments/att-1/content?ticket=abc',
          'https://api.company.local/api/v1',
        ),
      ).toBe('https://api.company.local/api/v1/attachments/att-1/content?ticket=abc');
      expect(
        resolveApiAssetUrl('https://s3.company.local/syncnote-assets/x.png', '/api/v1'),
      ).toBe('https://s3.company.local/syncnote-assets/x.png');
      expect(isExpiringPresignedImageUrl('/api/v1/attachments/att-1/content?ticket=abc')).toBe(
        true,
      );
    });

    it('deduplicates concurrent 401 refresh calls and replays original requests', async () => {
      const client = new ApiClient();
      client.setTokens({ accessToken: 'expired-access', refreshToken: 'valid-refresh' });

      let refreshCalls = 0;
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
        if (url.endsWith('/auth/refresh')) {
          refreshCalls += 1;
          return createJsonResponse({
            code: 0,
            message: 'ok',
            data: {
              tokens: { accessToken: 'fresh-access', refreshToken: 'fresh-refresh' },
              user: { id: 'u1', email: 'u1@test.local', username: 'u1' },
            },
          });
        }
        if (auth === 'Bearer expired-access') {
          return createJsonResponse({ message: 'Unauthorized' }, 401);
        }
        if (auth === 'Bearer fresh-access') {
          return createJsonResponse({ code: 0, message: 'ok', data: [{ id: 'ws-1', name: 'Main' }] });
        }
        return createJsonResponse({ message: 'Forbidden' }, 403);
      });
      globalThis.fetch = fetchMock as any;

      const [r1, r2] = await Promise.all([client.listWorkspaces(), client.listWorkspaces()]);
      expect(r1).toHaveLength(1);
      expect(r2).toHaveLength(1);
      expect(refreshCalls).toBe(1);
      expect(client.getToken()).toBe('fresh-access');
      expect(client.getRefreshToken()).toBe('fresh-refresh');
    });

    it('clears local session on logout even when server returns 401', async () => {
      const client = new ApiClient();
      client.setTokens({ accessToken: 'token-1', refreshToken: 'refresh-1' });
      const fetchMock = vi.fn(async () => createJsonResponse({ message: 'expired' }, 401));
      globalThis.fetch = fetchMock as any;

      await client.logout();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(client.getToken()).toBe('');
      expect(client.getRefreshToken()).toBe('');
    });
  });

  describe('attachmentUrlCache', () => {
    it('deduplicates concurrent URL resolutions and caches across repeated reads', async () => {
      const spy = vi
        .spyOn(apiClient, 'getAttachmentDownloadUrl')
        .mockResolvedValue({
          downloadUrl: 'https://minio.local/presigned/att-1?X-Amz-Signature=sig',
          filename: 'att-1.png',
        });

      const [u1, u2] = await Promise.all([
        resolveAttachmentUrl('att-1'),
        resolveAttachmentUrl('att-1'),
      ]);
      const u3 = await resolveAttachmentUrl('att-1');

      expect(u1).toBe('https://minio.local/presigned/att-1?X-Amz-Signature=sig');
      expect(u2).toBe(u1);
      expect(u3).toBe(u1);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(isExpiringPresignedImageUrl(u1)).toBe(true);
      expect(isExpiringPresignedImageUrl('attachment://att-1')).toBe(true);
      expect(isExpiringPresignedImageUrl('https://static.local/logo.png')).toBe(false);

      await resolveAttachmentUrl('att-1', true);
      expect(spy).toHaveBeenCalledTimes(2);
    });
  });

  describe('CommentMark extension commands', () => {
    it('resolves and removes comment marks by commentId without affecting siblings', () => {
      const editor = new Editor({
        extensions: [StarterKit, CommentMark],
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'First span ',
                  marks: [{ type: 'comment', attrs: { commentId: 'c-1', isResolved: false } }],
                },
                {
                  type: 'text',
                  text: 'plain ',
                },
                {
                  type: 'text',
                  text: 'Second span ',
                  marks: [{ type: 'comment', attrs: { commentId: 'c-1', isResolved: false } }],
                },
                {
                  type: 'text',
                  text: 'Other comment',
                  marks: [{ type: 'comment', attrs: { commentId: 'c-2', isResolved: false } }],
                },
              ],
            },
          ],
        },
      });

      expect(editor.commands.resolveCommentById('c-1', true)).toBe(true);
      let nodes = editor.getJSON().content?.[0]?.content ?? [];
      const c1Resolved = nodes.filter((n: any) =>
        n.marks?.some((m: any) => m.type === 'comment' && m.attrs?.commentId === 'c-1'),
      );
      expect(c1Resolved).toHaveLength(2);
      expect(c1Resolved.every((n: any) => n.marks[0].attrs.isResolved === true)).toBe(true);

      expect(editor.commands.removeCommentById('c-1')).toBe(true);
      nodes = editor.getJSON().content?.[0]?.content ?? [];
      const remainingComments = nodes
        .flatMap((n: any) => n.marks ?? [])
        .filter((m: any) => m.type === 'comment')
        .map((m: any) => m.attrs?.commentId);
      expect(remainingComments).toEqual(['c-2']);
      editor.destroy();
    });
  });

  describe('kbStore mutation integrity & permission handling', () => {
    it('preserves existing ACL whitelist when toggling isRestricted', async () => {
      const docNode = {
        id: 'doc-acl',
        workspaceId: 'ws-acl',
        parentId: null,
        title: 'Protected Doc',
        icon: null,
        cover: null,
        rank: '0000',
        isRestricted: false,
        updatedAt: new Date().toISOString(),
        children: [],
        contentMd: '',
        tags: [],
        versions: [],
        comments: [],
        shares: [],
        lockState: { isLocked: false },
      };
      (kbStore as any).workspaces = [
        {
          id: 'ws-acl',
          name: 'ACL Space',
          slug: 'acl-space',
          ownerId: 'u-1',
          role: 'OWNER' as any,
          createdAt: new Date().toISOString(),
        },
      ];
      (kbStore as any).tree = [docNode];
      (kbStore as any).activeWorkspaceId = 'ws-acl';

      const getAclsSpy = vi.spyOn(apiClient, 'getDocumentAcls').mockResolvedValue({
        isRestricted: false,
        whitelist: [
          { userId: 'u-alice', permission: 'EDIT', username: 'alice', email: 'a@local' },
          { userId: 'u-bob', permission: 'READ', username: 'bob', email: 'b@local' },
        ],
      });
      const setAclsSpy = vi.spyOn(apiClient, 'setDocumentAcls').mockResolvedValue({
        isRestricted: true,
        whitelist: [
          { userId: 'u-alice', permission: 'EDIT', username: 'alice', email: 'a@local' },
          { userId: 'u-bob', permission: 'READ', username: 'bob', email: 'b@local' },
        ],
      });

      await kbStore.toggleRestricted('doc-acl');

      expect(getAclsSpy).toHaveBeenCalledWith('doc-acl');
      expect(setAclsSpy).toHaveBeenCalledWith('doc-acl', {
        isRestricted: true,
        whitelist: [
          { userId: 'u-alice', permission: 'EDIT' },
          { userId: 'u-bob', permission: 'READ' },
        ],
      });
      expect(kbStore.findDoc('doc-acl')?.isRestricted).toBe(true);
    });

    it('rolls back updateDocMeta and surfaces lastError on authenticated failure', async () => {
      const docNode = {
        id: 'doc-meta',
        workspaceId: 'ws-meta',
        parentId: null,
        title: 'Doc Meta',
        icon: '📄',
        cover: null,
        rank: '0000',
        isRestricted: false,
        updatedAt: '2026-12-01T00:00:00.000Z',
        children: [],
        contentMd: '',
        tags: [],
        versions: [],
        comments: [],
        shares: [],
        lockState: { isLocked: false },
      };
      (kbStore as any).workspaces = [
        {
          id: 'ws-meta',
          name: 'Meta Space',
          slug: 'meta-space',
          ownerId: 'u-real',
          role: 'OWNER' as any,
          createdAt: new Date().toISOString(),
        },
      ];
      (kbStore as any).tree = [docNode];
      (kbStore as any).activeWorkspaceId = 'ws-meta';
      (kbStore as any).storageUserId = 'u-real';
      (kbStore as any).isDemoMode = false;

      vi.spyOn(apiClient, 'updateDocumentMeta').mockRejectedValue(new TypeError('Failed to fetch'));

      kbStore.updateDocMeta('doc-meta', { icon: '🚀' });
      await new Promise((r) => setTimeout(r, 15));

      expect(kbStore.findDoc('doc-meta')?.icon).toBe('📄');
      expect(kbStore.getLastError()).toBe('Failed to fetch');
    });

    it('tracks per-document effective permissions accurately', () => {
      kbStore.setDocEffectivePermission('doc-view', DocPermission.READ);
      expect(kbStore.getDocEffectivePermission('doc-view')).toBe(DocPermission.READ);
    });
  });

  describe('UI error formatting & clipboard fallback', () => {
    it('formats 429 Retry-After hints and flattens NestJS array validation messages', async () => {
      expect(normalizeServerErrorMessage(['邮箱格式不正确', '密码至少 8 位'])).toBe(
        '邮箱格式不正确；密码至少 8 位',
      );
      expect(
        formatApiErrorMessage({ status: 429, message: 'Too Many Requests', retryAfterSeconds: 45 }),
      ).toBe('操作过于频繁，请稍后再试（约 45 秒后可重试）');
      expect(formatApiErrorMessage(new TypeError('Failed to fetch'))).toBe(
        '无法连接服务端，请检查网络或服务状态',
      );

      const client = new ApiClient();
      globalThis.fetch = vi.fn(async () => ({
        ok: false,
        status: 429,
        headers: {
          get: (name: string) => {
            const lower = name.toLowerCase();
            if (lower === 'retry-after') return '30';
            if (lower === 'content-type') return 'application/json';
            return null;
          },
        },
        json: async () => ({ message: 'Too Many Requests' }),
        text: async () => JSON.stringify({ message: 'Too Many Requests' }),
      })) as any;

      let captured: unknown;
      try {
        await client.listWorkspaces();
      } catch (err) {
        captured = err;
      }

      expect(captured).toBeInstanceOf(ApiRequestError);
      expect((captured as ApiRequestError).status).toBe(429);
      expect((captured as ApiRequestError).retryAfterSeconds).toBe(30);
      expect((captured as ApiRequestError).message).toContain('30 秒');
    });

    it('falls back to execCommand when Clipboard API rejects and restores focus', async () => {
      const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
      const originalDocument = (globalThis as any).document;

      const writeTextMock = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: writeTextMock } },
      });

      const restoreFocus = vi.fn();
      const select = vi.fn();
      const remove = vi.fn();
      const dialog = { appendChild: vi.fn() };
      const button = { focus: restoreFocus, closest: vi.fn().mockReturnValue(dialog) };
      const textareaStub = {
        value: '',
        selectionEnd: 0,
        setAttribute: vi.fn(),
        style: { cssText: '' },
        focus: () => { (globalThis as any).document.activeElement = textareaStub; },
        select,
        setSelectionRange: (_start: number, end: number) => { textareaStub.selectionEnd = end; },
        remove,
      };
      const execCommand = vi.fn().mockReturnValue(true);
      (globalThis as any).document = {
        activeElement: button,
        createElement: vi.fn().mockReturnValue(textareaStub),
        body: { appendChild: vi.fn() },
        execCommand,
      };

      try {
        const ok = await copyTextToClipboard('https://lan.local/?docId=123');
        expect(ok).toBe(true);
        expect(writeTextMock).toHaveBeenCalledWith('https://lan.local/?docId=123');
        expect(execCommand).toHaveBeenCalledWith('copy');
        expect(dialog.appendChild).toHaveBeenCalledWith(textareaStub);
        expect(textareaStub.value).toBe('https://lan.local/?docId=123');
        expect(remove).toHaveBeenCalled();
        expect(restoreFocus).toHaveBeenCalledWith({ preventScroll: true });
      } finally {
        if (originalDescriptor) {
          Object.defineProperty(globalThis, 'navigator', originalDescriptor);
        } else {
          delete (globalThis as any).navigator;
        }
        (globalThis as any).document = originalDocument;
      }
    });
  });
});
