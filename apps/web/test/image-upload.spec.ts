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
