import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../src/services/apiClient';
import { downloadDocument } from '../src/services/downloadDocument';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Document export download', () => {
  it.each(['markdown', 'html', 'pdf', 'docx'] as const)(
    'does not create a %s download when the server denies the request',
    async (format) => {
      vi.spyOn(apiClient, 'exportDoc').mockRejectedValue(new Error('没有导出该文档的权限'));
      const createObjectURL = vi.fn();
      vi.stubGlobal('URL', { createObjectURL });
      await expect(downloadDocument('doc-1', '文档', format)).rejects.toThrow('没有导出该文档的权限');
      expect(createObjectURL).not.toHaveBeenCalled();
    },
  );

  it('downloads the returned file and releases the object URL', async () => {
    const blob = new Blob(['data'], { type: 'application/pdf' });
    vi.spyOn(apiClient, 'exportDoc').mockResolvedValue(blob);
    const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
    const appendChild = vi.fn();
    const createObjectURL = vi.fn(() => 'blob:test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.stubGlobal('document', { createElement: () => link, body: { appendChild } });
    await downloadDocument('doc-1', '文档', 'pdf');
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(link.download).toBe('文档.pdf');
    expect(link.click).toHaveBeenCalledOnce();
    expect(link.remove).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
  });

  it('reports an authorization failure from the export API', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    await expect(apiClient.exportDoc('doc-1', 'pdf')).rejects.toThrow('没有导出该文档的权限');
  });

  it('refreshes the session and retries export once on 401', async () => {
    apiClient.setTokens({ accessToken: 'expired-token', refreshToken: 'refresh-ok' });
    const exportedBlob = new Blob(['pdf-content'], { type: 'application/pdf' });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          code: 0,
          data: { accessToken: 'fresh-token', refreshToken: 'refresh-next', expiresIn: 7200 },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        blob: async () => exportedBlob,
      });
    vi.stubGlobal('fetch', fetchMock);

    const blob = await apiClient.exportDoc('doc-1', 'pdf');
    expect(blob).toBe(exportedBlob);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer fresh-token');
    apiClient.clearSession();
  });
});
