import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function storage() {
  const data = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
  vi.stubGlobal('window', { localStorage });
  vi.stubGlobal('localStorage', localStorage);
  return { data, localStorage };
}

describe('Account sessions', () => {
  it('does not create or log into a default account without a token', async () => {
    storage();
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const client = new ApiClient();
    await expect(client.ensureAuth()).rejects.toThrow('请先登录');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('retains the saved token when the backend is temporarily unreachable', async () => {
    const { localStorage } = storage();
    localStorage.setItem('syncnote_access_token', 'saved-token');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network unavailable')));
    const client = new ApiClient();
    await expect(client.ensureAuth()).rejects.toThrow('network unavailable');
    expect(localStorage.getItem('syncnote_access_token')).toBe('saved-token');
  });

  it('clears an expired token after a 401 response', async () => {
    const { localStorage } = storage();
    localStorage.setItem('syncnote_access_token', 'expired-token');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ message: 'expired' }) }));
    const client = new ApiClient();
    await expect(client.ensureAuth()).rejects.toThrow('登录状态已失效');
    expect(localStorage.getItem('syncnote_access_token')).toBeNull();
  });

  it.each([503, 'network'] as const)('keeps the saved session through a temporary refresh failure (%s), then recovers', async (failure) => {
    const { localStorage } = storage();
    localStorage.setItem('syncnote_access_token', 'expired-access');
    localStorage.setItem('syncnote_refresh_token', 'existing-refresh');
    const unauthorized = () => Response.json({ message: 'expired' }, { status: 401 });
    const freshTokens = { accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 900 };
    const freshUser = { id: 'user-recovered', email: 'user@example.invalid', username: 'Recovered' };
    const fetch = vi.fn()
      .mockResolvedValueOnce(unauthorized());
    if (failure === 'network') fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    else fetch.mockResolvedValueOnce(Response.json({ message: 'auth unavailable' }, { status: 503 }));
    fetch
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(Response.json({ code: 0, message: 'ok', data: freshTokens }))
      .mockResolvedValueOnce(Response.json({ code: 0, message: 'ok', data: freshUser }));
    vi.stubGlobal('fetch', fetch);

    const client = new ApiClient();
    if (failure === 'network') await expect(client.ensureAuth()).rejects.toThrow('Failed to fetch');
    else await expect(client.ensureAuth()).rejects.toHaveProperty('status', 503);
    expect(localStorage.getItem('syncnote_access_token')).toBe('expired-access');
    expect(localStorage.getItem('syncnote_refresh_token')).toBe('existing-refresh');
    await expect(client.ensureAuth()).resolves.toEqual({ user: freshUser, token: 'new-access' });
    expect(fetch.mock.calls[3][0]).toMatch(/\/auth\/refresh$/);
    expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual({ refreshToken: 'existing-refresh' });
    expect(fetch.mock.calls[4][1].headers.Authorization).toBe('Bearer new-access');
    expect(localStorage.getItem('syncnote_refresh_token')).toBe('new-refresh');
  });

  it.each([401, 403])('clears the saved session when refresh explicitly denies it (%s)', async (status) => {
    const { localStorage } = storage();
    localStorage.setItem('syncnote_access_token', 'expired-access');
    localStorage.setItem('syncnote_refresh_token', 'rejected-refresh');
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ message: 'expired' }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ message: 'rejected' }, { status }));
    vi.stubGlobal('fetch', fetch);

    const client = new ApiClient();
    await expect(client.ensureAuth()).rejects.toHaveProperty('status', 401);
    expect(localStorage.getItem('syncnote_access_token')).toBeNull();
    expect(localStorage.getItem('syncnote_refresh_token')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps separate local caches for different users without deleting the old cache', () => {
    const { localStorage } = storage();
    localStorage.setItem('syncnote_local_cache_v2', 'old-cache');
    localStorage.setItem('syncnote_local_cache_v2:user-a', JSON.stringify({ tree: [{ id: 'doc-a' }] }));
    localStorage.setItem('syncnote_local_cache_v2:user-b', JSON.stringify({ tree: [{ id: 'doc-b' }] }));
    const store = new KnowledgeBaseStore();
    store.prepareUser('user-a');
    expect(store.getTree()[0].id).toBe('doc-a');
    store.prepareUser('user-b');
    expect(store.getTree()[0].id).toBe('doc-b');
    expect(localStorage.getItem('syncnote_local_cache_v2')).toBe('old-cache');
  });

  it('deduplicates initialization and ignores an old session after logout', async () => {
    storage();
    const store = new KnowledgeBaseStore();
    store.prepareUser('user-a');
    vi.spyOn(apiClient, 'ensureAuth').mockResolvedValue({ user: { id: 'user-a' } as any, token: 'token-a' });
    let complete!: (value: any[]) => void;
    const list = vi.spyOn(apiClient, 'listWorkspaces').mockReturnValue(new Promise((resolve) => { complete = resolve; }));
    const create = vi.spyOn(apiClient, 'createWorkspace');
    const first = store.init();
    const second = store.init();
    expect(first).toBe(second);
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    store.suspendUser();
    complete([]);
    await first;
    expect(create).not.toHaveBeenCalled();
  });
});
