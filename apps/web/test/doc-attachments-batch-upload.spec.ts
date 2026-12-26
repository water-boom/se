import { describe, expect, it, vi } from 'vitest';
import {
  executeAttachmentUploadBatch,
  type AttachmentUploadProgress,
} from '../src/components/Drawers/DocAttachmentsDrawer';

describe('DocAttachmentsDrawer batch upload', () => {
  it('continues uploading remaining files when one fails and reports progress', async () => {
    const fileA = new File(['a'], 'a.txt', { type: 'text/plain' });
    const fileB = new File(['b'], 'b.txt', { type: 'text/plain' });
    const fileC = new File(['c'], 'c.txt', { type: 'text/plain' });

    const progressEvents: AttachmentUploadProgress[] = [];
    const uploadFn = vi.fn(async (file: File) => {
      if (file.name === 'b.txt') {
        throw new Error('超过空间配额');
      }
      return { id: file.name };
    });

    const result = await executeAttachmentUploadBatch(
      [fileA, fileB, fileC],
      uploadFn,
      (p) => progressEvents.push(p),
      (err, fallback) => (err instanceof Error ? err.message : fallback),
    );

    expect(uploadFn).toHaveBeenCalledTimes(3);
    expect(result.succeededCount).toBe(2);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]!.file).toBe(fileB);
    expect(result.failures[0]!.error).toBe('超过空间配额');
    expect(progressEvents).toEqual([
      { current: 1, total: 3, name: 'a.txt' },
      { current: 2, total: 3, name: 'b.txt' },
      { current: 3, total: 3, name: 'c.txt' },
    ]);
  });

  it('returns zero failures when all files succeed', async () => {
    const files = [new File(['1'], 'one.md'), new File(['2'], 'two.md')];
    const uploadFn = vi.fn().mockResolvedValue({ ok: true });

    const result = await executeAttachmentUploadBatch(files, uploadFn);

    expect(result.succeededCount).toBe(2);
    expect(result.failures).toEqual([]);
  });
});
