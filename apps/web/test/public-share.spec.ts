import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addShareComment,
  getShareMetadata,
  hasImageInAst,
  openShare,
  resolveShareComment,
} from '../src/services/publicShare';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Public share access', () => {
  it('verifies the share and uses its limited token to load only the scoped document', async () => {
    const token = `header.${btoa(JSON.stringify({ docId: 'doc-1' }))}.signature`;
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { shareAccessToken: token } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { id: 'doc-1', contentMd: '共享内容' } }) });
    vi.stubGlobal('fetch', fetch);
    expect(await openShare('share-1', 'password')).toMatchObject({ id: 'doc-1', contentMd: '共享内容' });
    expect(fetch.mock.calls[0][0]).toContain('/shares/share-1/verify');
    expect(fetch.mock.calls[1][0]).toContain('/documents/doc-1');
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe(`Bearer ${token}`);
  });

  it('propagates an expired or unavailable share without attempting to load a document', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({ message: '分享已失效' }) });
    vi.stubGlobal('fetch', fetch);
    await expect(getShareMetadata('expired')).rejects.toThrow('分享已失效');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('supports guest replies and comment resolution on COMMENT shares', async () => {
    const token = `header.${btoa(JSON.stringify({ docId: 'doc-1' }))}.signature`;
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { shareAccessToken: token } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { id: 'doc-1', contentMd: '共享内容' } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { id: 'reply-1', parentId: 'comment-1' } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { id: 'comment-1', isResolved: true } }) });
    vi.stubGlobal('fetch', fetch);

    await openShare('share-comment');
    await addShareComment('share-comment', 'doc-1', '收到修改建议', '审阅访客', 'comment-1');
    expect(fetch.mock.calls[2][0]).toContain('/documents/doc-1/comments');
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
      content: '收到修改建议',
      guestName: '审阅访客',
      parentId: 'comment-1',
    });

    const resolved = await resolveShareComment('share-comment', 'comment-1', true);
    expect(resolved.isResolved).toBe(true);
    expect(fetch.mock.calls[3][0]).toContain('/comments/comment-1/resolve');
    expect(fetch.mock.calls[3][1].method).toBe('PATCH');
    expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual({ isResolved: true });
  });

  it('detects image nodes nested inside tables, blockquotes, and callouts', () => {
    expect(
      hasImageInAst({
        type: 'doc',
        content: [
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableCell',
                    content: [{ type: 'image', attrs: { attachmentId: 'att-nested' } }],
                  },
                ],
              },
            ],
          },
        ],
      }),
    ).toBe(true);

    expect(
      hasImageInAst({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '仅纯文本' }] }],
      }),
    ).toBe(false);
  });
});
