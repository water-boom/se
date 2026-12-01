import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiClient, computeFileSha256 } from '../src/services/apiClient';
import { markdownToHtml } from '../src/components/Editor/CollabEditor';

describe('Task-32: Image Upload Pipeline & Markdown Image Rendering', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes 64-character SHA-256 hex hash for a file blob', async () => {
    const textBlob = new Blob(['SyncNote Image Binary Content Test'], { type: 'image/png' });
    const hash = await computeFileSha256(textBlob);
    expect(hash).toHaveLength(64);
    expect(/^[0-9a-f]{64}$/.test(hash)).toBe(true);
  });

  it('computes the correct SHA-256 when Web Crypto is unavailable on the LAN', async () => {
    vi.stubGlobal('crypto', undefined);
    try {
      await expect(computeFileSha256(new Blob(['abc']))).resolves.toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uploads a PDF using its own MIME type and defers generating a download URL', async () => {
    const file = new File(['%PDF-test'], '验收说明.pdf', { type: 'application/pdf' });
    const uploadUrl = 'https://minio.local/test.pdf?upload=true';
    const presign = vi.spyOn(apiClient, 'presignUpload').mockResolvedValueOnce({
      isHitDeduplication: false,
      attachmentId: 'att-pdf',
      uploadUrl,
      fileKey: 'workspaces/ws-1/attachments/test.pdf',
    });
    const put = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response());
    const confirm = vi.spyOn(apiClient, 'confirmUpload').mockResolvedValueOnce({
      id: 'att-pdf',
      filename: file.name,
      fileSize: file.size,
      mimeType: file.type,
      fileKey: 'workspaces/ws-1/attachments/test.pdf',
      docId: 'doc-1',
      createdAt: new Date().toISOString(),
    });
    const getDownload = vi.spyOn(apiClient, 'getAttachmentDownloadUrl');

    await expect(apiClient.uploadAttachment(file, 'ws-1', 'doc-1')).resolves.toEqual({
      attachmentId: 'att-pdf',
      filename: file.name,
      isExisted: false,
    });
    expect(presign).toHaveBeenCalledWith({
      workspaceId: 'ws-1',
      docId: 'doc-1',
      filename: file.name,
      fileSize: file.size,
      mimeType: 'application/pdf',
      fileSha256: await computeFileSha256(file),
    });
    expect(put).toHaveBeenCalledWith(uploadUrl, {
      method: 'PUT',
      body: file,
      headers: { 'Content-Type': 'application/pdf' },
    });
    expect(confirm).toHaveBeenCalledWith({ attachmentId: 'att-pdf' });
    expect(getDownload).not.toHaveBeenCalled();
  });

  it('reuses a normal file without a binary PUT or an immediate download URL', async () => {
    const file = new File(['opaque archive'], 'sample.zip');
    const presign = vi.spyOn(apiClient, 'presignUpload').mockResolvedValueOnce({
      isHitDeduplication: true,
      attachmentId: 'att-zip',
      fileKey: 'workspaces/ws-1/attachments/archive.zip',
    });
    const put = vi.spyOn(globalThis, 'fetch');
    const confirm = vi.spyOn(apiClient, 'confirmUpload');
    const getDownload = vi.spyOn(apiClient, 'getAttachmentDownloadUrl');

    await expect(apiClient.uploadAttachment(file, 'ws-1', 'doc-1')).resolves.toEqual({
      attachmentId: 'att-zip',
      filename: file.name,
      isExisted: true,
    });
    expect(presign).toHaveBeenCalledWith(expect.objectContaining({
      filename: 'sample.zip',
      mimeType: 'application/octet-stream',
    }));
    expect(put).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(getDownload).not.toHaveBeenCalled();
  });

  it('successfully handles image deduplication (秒传) without uploading binary stream', async () => {
    const mockFile = new File(['fake-image-bytes'], 'architecture.png', { type: 'image/png' });

    vi.spyOn(apiClient, 'presignUpload').mockResolvedValueOnce({
      isHitDeduplication: true,
      attachmentId: 'att-dedup-123',
      fileKey: 'workspaces/ws-1/attachments/arch.png',
    });

    vi.spyOn(apiClient, 'getAttachmentDownloadUrl').mockResolvedValueOnce({
      downloadUrl: 'https://minio.local/syncnote-assets/arch.png?token=exp',
      filename: 'architecture.png',
    });

    const result = await apiClient.uploadImagePipeline(mockFile, 'ws-1', 'doc-1');

    expect(result.isExisted).toBe(true);
    expect(result.attachmentId).toBe('att-dedup-123');
    expect(result.fileUrl).toContain('https://minio.local/syncnote-assets/arch.png');
    expect(result.filename).toBe('architecture.png');
  });

  it('performs direct S3 PUT upload and confirms metadata when not deduplicated', async () => {
    const mockFile = new File(['brand-new-image'], 'new-design.jpg', { type: 'image/jpeg' });

    vi.spyOn(apiClient, 'presignUpload').mockResolvedValueOnce({
      isHitDeduplication: false,
      attachmentId: 'att-new-456',
      uploadUrl: 'https://minio.local/syncnote-assets/new-design.jpg?upload=true',
      fileKey: 'workspaces/ws-1/attachments/new-design.jpg',
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => {
      return new Response(null, { status: 200 });
    });

    vi.spyOn(apiClient, 'confirmUpload').mockResolvedValueOnce({
      id: 'att-new-456',
      filename: 'new-design.jpg',
      fileSize: mockFile.size,
      mimeType: 'image/jpeg',
      fileKey: 'workspaces/ws-1/attachments/new-design.jpg',
      docId: 'doc-1',
      createdAt: new Date().toISOString(),
    });

    vi.spyOn(apiClient, 'getAttachmentDownloadUrl').mockResolvedValueOnce({
      downloadUrl: 'https://minio.local/syncnote-assets/new-design.jpg?token=fresh',
      filename: 'new-design.jpg',
    });

    const result = await apiClient.uploadImagePipeline(mockFile, 'ws-1', 'doc-1');

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://minio.local/syncnote-assets/new-design.jpg?upload=true',
      expect.objectContaining({
        method: 'PUT',
        body: mockFile,
      }),
    );
    expect(result.isExisted).toBe(false);
    expect(result.attachmentId).toBe('att-new-456');
    expect(result.fileUrl).toContain('https://minio.local/syncnote-assets/new-design.jpg');
  });

  it('markdownToHtml converts image markdown syntax into HTML <img> tag with rounded style', () => {
    const md = 'Here is the diagram:\n\n![Architecture Flow](https://minio.local/assets/diagram.png)';
    const html = markdownToHtml(md);

    expect(html).toContain('<img src="https://minio.local/assets/diagram.png" alt="Architecture Flow"');
    expect(html).toContain('rounded-lg');
  });
});
