import { CommentDto, DocumentDetailResponse, PublicShareMetadata, ShareAuthResponse } from '@syncnote/shared';
import { API_BASE_URL } from './apiClient';
const sessions = new Map<string, string>();

export function shareHeaders(token: string): Record<string, string> {
  const credential = sessions.get(token);
  if (!credential) throw new Error('请先验证分享链接');
  return { Authorization: `Bearer ${credential}` };
}

export function getShareComments(token: string, docId: string): Promise<CommentDto[]> {
  return request(`/documents/${encodeURIComponent(docId)}/comments`, { headers: shareHeaders(token) });
}

export function addShareComment(
  token: string,
  docId: string,
  content: string,
  guestName?: string,
): Promise<CommentDto> {
  return request(`/documents/${encodeURIComponent(docId)}/comments`, {
    method: 'POST',
    headers: { ...shareHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, ...(guestName?.trim() ? { guestName: guestName.trim() } : {}) }),
  });
}

export async function refreshShareImages(token: string, ast: Record<string, any>): Promise<Record<string, any>> {
  const copy = structuredClone(ast);
  const visit = async (node: any): Promise<void> => {
    if (node.type === 'image' && node.attrs?.attachmentId) {
      const file = await request<{ downloadUrl: string }>(`/attachments/${encodeURIComponent(node.attrs.attachmentId)}/download`, { headers: shareHeaders(token) });
      node.attrs.src = file.downloadUrl;
    }
    await Promise.all((node.content || []).map(visit));
  };
  await visit(copy);
  return copy;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.message || `请求失败（${response.status}）`);
  return (payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload) as T;
}

export function getShareMetadata(token: string): Promise<PublicShareMetadata> {
  return request(`/shares/${encodeURIComponent(token)}`);
}

export async function openShare(token: string, password?: string): Promise<DocumentDetailResponse> {
  const auth = await request<ShareAuthResponse>(`/shares/${encodeURIComponent(token)}/verify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }),
  });
  sessions.set(token, auth.shareAccessToken);
  // The decoded ID selects the endpoint only; the server validates the signed credential and document scope.
  const encoded = auth.shareAccessToken.split('.')[1];
  if (!encoded) throw new Error('分享凭证格式错误');
  let docId: unknown;
  try { docId = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))).docId; }
  catch { throw new Error('分享凭证格式错误'); }
  if (typeof docId !== 'string' || !docId) throw new Error('分享凭证缺少文档信息');
  return request(`/documents/${encodeURIComponent(docId)}`, {
    headers: { Authorization: `Bearer ${auth.shareAccessToken}` },
  });
}
