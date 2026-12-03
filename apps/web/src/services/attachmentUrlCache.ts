import { apiClient } from './apiClient';

interface CachedAttachmentUrl {
  url: string;
  expiresAt: number;
}

const URL_CACHE_TTL_MS = 4 * 60 * 1000;
const cache = new Map<string, CachedAttachmentUrl>();
const inFlight = new Map<string, Promise<string>>();

export function isExpiringPresignedImageUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return (
    url.includes('X-Amz-Signature=') ||
    url.includes('X-Amz-Credential=') ||
    url.includes('X-Amz-Expires=') ||
    url.includes('downloadSignature=') ||
    url.includes('uploadSignature=') ||
    url.includes('ticket=') ||
    /\/attachments\/[^/]+\/content\b/.test(url) ||
    url.startsWith('attachment://')
  );
}

/**
 * 本地解析并缓存附件临时下载 URL（带单飞合并与 TTL），避免任何向 Yjs CRDT 写入过期签名的行为。
 */
export async function resolveAttachmentUrl(attachmentId: string, force = false): Promise<string> {
  if (!attachmentId) return '';
  const now = Date.now();
  const cached = cache.get(attachmentId);
  if (!force && cached && cached.expiresAt > now) {
    return cached.url;
  }

  const existing = inFlight.get(attachmentId);
  if (existing) {
    return existing;
  }

  const promise = apiClient
    .getAttachmentDownloadUrl(attachmentId)
    .then(({ downloadUrl }) => {
      cache.set(attachmentId, {
        url: downloadUrl,
        expiresAt: Date.now() + URL_CACHE_TTL_MS,
      });
      return downloadUrl;
    })
    .finally(() => {
      if (inFlight.get(attachmentId) === promise) {
        inFlight.delete(attachmentId);
      }
    });

  inFlight.set(attachmentId, promise);
  return promise;
}

export function clearAttachmentUrlCache(): void {
  cache.clear();
  inFlight.clear();
}
