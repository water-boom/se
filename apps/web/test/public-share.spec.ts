import { afterEach, describe, expect, it, vi } from 'vitest';
import { getShareMetadata, openShare } from '../src/services/publicShare';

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
});
