import { DocumentDetailResponse, PublicShareMetadata, ShareAuthResponse } from '@syncnote/shared';
import { API_BASE_URL } from './apiClient';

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
