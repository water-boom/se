import { ApiRequestError, parseRetryAfterHeader, readApiResponse } from './httpTransport';
import type {
  KnowledgeReviewQueryResponse,
  KnowledgeReviewResponse,
  RecordKnowledgeReviewInput,
} from './knowledgeReview';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { formatApiErrorMessage } from '../lib/errorMessage';
import { resolveApiAssetUrl, resolveApiBaseUrl } from '../config/endpoints';
import {
  AuthResponseData,
  AuthTokens,
  UserProfile,
  WorkspaceSummary,
  WorkspaceInvitation,
  InvitationPreview,
  WorkspaceMemberDto,
  DocumentTreeNode,
  DocumentDetailResponse,
  TrashItemDto,
  TagDto,
  FavoriteItemDto,
  DocumentVersionSummary,
  DocumentVersionDetail,
  VersionDiffResult,
  CommentDto,
  ShareItemDto,
  CreateShareDto,
  LockDocumentResponse,
  UpdateProfileDto,
  UpdatePasswordDto,
  UpdateWorkspaceDto,
  TransferWorkspaceOwnerDto,
  ReorderFavoritesDto,
  AuditLogDto,
  WorkspaceStorageStatsDto,
  AttachmentDto,
  PresignUploadDto,
  PresignUploadResponse,
  ConfirmUploadDto,
  SetAclDto,
  AclItemDto,
  CreateDocumentDto,
  UpdateDocumentMetaDto,
  SearchQueryDto,
  SearchResultItem,
  WorkspaceAttachmentQueryDto,
  WorkspaceTemplateDto,
  CreateWorkspaceTemplateDto,
  UpdateWorkspaceTemplateDto,
} from '@syncnote/shared';

export const API_BASE_URL = resolveApiBaseUrl();

export const STORAGE_ACCESS_TOKEN_KEY = 'syncnote_access_token';
export const STORAGE_REFRESH_TOKEN_KEY = 'syncnote_refresh_token';

export { ApiRequestError } from './httpTransport';

/** 流式计算 SHA-256，支持无 Web Crypto 的局域网 HTTP 页面。 */
export async function computeFileSha256(file: Blob): Promise<string> {
  const hash = sha256.create();
  const reader = file.stream().getReader();
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      hash.update(chunk.value);
    }
    return bytesToHex(hash.digest());
  } finally {
    reader.releaseLock();
  }
}

export class ApiClient {
  private token: string | null = null;
  private refreshToken: string | null = null;
  private currentUser: UserProfile | null = null;
  private sessionEpoch = 0;
  private refreshInFlight: { epoch: number; promise: Promise<boolean> } | null = null;

  constructor() {
    if (typeof window !== 'undefined' && window.localStorage) {
      this.token = localStorage.getItem(STORAGE_ACCESS_TOKEN_KEY);
      this.refreshToken = localStorage.getItem(STORAGE_REFRESH_TOKEN_KEY);
    }
  }

  getToken(): string {
    return this.token || '';
  }

  getRefreshToken(): string {
    return this.refreshToken || '';
  }

  setToken(token: string | null) {
    if (token !== this.token) this.setTokens(token ? { accessToken: token } : null);
  }

  setTokens(tokens: Partial<AuthTokens> | null) {
    this.sessionEpoch++;
    this.currentUser = null;
    this.persistTokens(tokens);
  }

  private persistTokens(tokens: Partial<AuthTokens> | null) {
    this.token = tokens?.accessToken ?? null;
    this.refreshToken = tokens?.refreshToken ?? null;
    if (typeof window !== 'undefined' && window.localStorage) {
      if (this.token) localStorage.setItem(STORAGE_ACCESS_TOKEN_KEY, this.token);
      else localStorage.removeItem(STORAGE_ACCESS_TOKEN_KEY);
      if (this.refreshToken) localStorage.setItem(STORAGE_REFRESH_TOKEN_KEY, this.refreshToken);
      else localStorage.removeItem(STORAGE_REFRESH_TOKEN_KEY);
    }
  }

  private requireSameSession(epoch: number) {
    if (this.sessionEpoch !== epoch) throw new ApiRequestError('当前会话已变更，请重试。', 409);
  }

  getCurrentUser(): UserProfile | null {
    return this.currentUser;
  }

  private async tryRefreshSession(epoch: number): Promise<boolean> {
    const refreshToken = this.refreshToken;
    if (!refreshToken || epoch !== this.sessionEpoch) return false;
    if (this.refreshInFlight?.epoch === epoch) return this.refreshInFlight.promise;

    const current = () => epoch === this.sessionEpoch && this.refreshToken === refreshToken;
    const promise = (async () => {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!current()) return false;
      if (res.status === 401 || res.status === 403) {
        this.clearSession();
        return false;
      }

      // A rotation can only renew the same principal. Older deployments may also return its updated profile.
      const data = await readApiResponse<AuthTokens | AuthResponseData | null>(res, true);
      if (!current()) return false;
      const wrapped = data && typeof data === 'object' && 'tokens' in data ? data : null;
      const tokens = wrapped ? wrapped.tokens : data as AuthTokens | null;
      if (!tokens?.accessToken || !tokens.refreshToken) {
        throw new ApiRequestError('会话刷新结果暂不可用，请稍后重试。', 502);
      }
      this.persistTokens(tokens);
      if (wrapped?.user) this.currentUser = wrapped.user;
      return true;
    })();
    this.refreshInFlight = { epoch, promise };
    const cleanup = () => {
      if (this.refreshInFlight?.promise === promise) this.refreshInFlight = null;
    };
    void promise.then(cleanup, cleanup);
    return promise;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
    retried = false,
  ): Promise<T> {
    const epoch = this.sessionEpoch;
    const dispatchedToken = this.token;
    const url = `${API_BASE_URL}${endpoint}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };

    if (dispatchedToken) headers['Authorization'] = `Bearer ${dispatchedToken}`;

    const response = await fetch(url, {
      ...options,
      headers,
    });

    const skipRefresh =
      endpoint === '/auth/login' ||
      endpoint === '/auth/register' ||
      endpoint === '/auth/refresh' ||
      endpoint === '/auth/logout';

    if (response.status === 401 && !retried && !skipRefresh && !options.signal?.aborted && epoch === this.sessionEpoch && this.refreshToken) {
      const alreadyRotated = Boolean(this.token && dispatchedToken !== this.token);
      const refreshed = alreadyRotated || await this.tryRefreshSession(epoch);
      // A late 401 must not authenticate or replay the older request as the next signed-in account.
      if (refreshed && epoch === this.sessionEpoch) return this.request<T>(endpoint, options, true);
    }

    return readApiResponse<T>(response);
  }

  async ensureAuth(): Promise<{ user: UserProfile; token: string }> {
    if (!this.token) throw new ApiRequestError('请先登录', 401);
    if (this.currentUser) return { user: this.currentUser, token: this.token };
    const epoch = this.sessionEpoch;
    try {
      const user = await this.request<UserProfile>('/auth/me');
      this.requireSameSession(epoch);
      this.currentUser = user;
      return { user, token: this.token };
    } catch (error) {
      if (epoch === this.sessionEpoch && error instanceof ApiRequestError && error.status === 401) {
        this.clearSession();
      }
      throw error;
    }
  }

  async updateProfile(dto: UpdateProfileDto): Promise<UserProfile> {
    const epoch = this.sessionEpoch;
    const user = await this.request<UserProfile>('/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(dto),
    });
    this.requireSameSession(epoch);
    this.currentUser = user;
    return user;
  }

  async updatePassword(dto: UpdatePasswordDto): Promise<{ success: boolean; message: string }> {
    return this.request<{ success: boolean; message: string }>('/auth/password', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  async login(email: string, password: string): Promise<UserProfile> {
    const epoch = this.sessionEpoch;
    const res = await this.request<AuthResponseData>('/auth/login', {
      method: 'POST', body: JSON.stringify({ email, password }),
    });
    this.requireSameSession(epoch);
    this.setTokens(res.tokens);
    this.currentUser = res.user;
    return res.user;
  }

  async register(email: string, username: string, password: string): Promise<UserProfile> {
    const epoch = this.sessionEpoch;
    const res = await this.request<AuthResponseData>('/auth/register', {
      method: 'POST', body: JSON.stringify({ email, username, password }),
    });
    this.requireSameSession(epoch);
    this.setTokens(res.tokens);
    this.currentUser = res.user;
    return res.user;
  }

  clearSession(): void {
    this.setTokens(null);
  }

  async logout(): Promise<void> {
    const epoch = this.sessionEpoch;
    try {
      if (this.token) {
        await this.request<{ success: boolean }>('/auth/logout', { method: 'POST' });
      }
    } catch (err) {
      if (!(err instanceof ApiRequestError && err.status === 401)) {
        throw err;
      }
    } finally {
      if (epoch === this.sessionEpoch) this.clearSession();
    }
  }

  listInvitations(wsId: string) {
    return this.request<WorkspaceInvitation[]>(`/workspaces/${wsId}/invitations`);
  }

  createInvitation(wsId: string, role: WorkspaceInvitation['role']) {
    return this.request<WorkspaceInvitation & { token: string }>(`/workspaces/${wsId}/invitations`, {
      method: 'POST', body: JSON.stringify({ role }),
    });
  }

  revokeInvitation(wsId: string, id: string) {
    return this.request<{ success: boolean }>(`/workspaces/${wsId}/invitations/${id}`, { method: 'DELETE' });
  }

  resolveInvitation(token: string, action: 'preview' | 'accept') {
    return this.request<InvitationPreview>(`/workspaces/invitations/${action}`, {
      method: 'POST', body: JSON.stringify({ token }),
    });
  }

  async listWorkspaces(): Promise<WorkspaceSummary[]> {
    return this.request<WorkspaceSummary[]>('/workspaces');
  }

  async createWorkspace(name: string, slug: string): Promise<WorkspaceSummary> {
    return this.request<WorkspaceSummary>('/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name, slug }),
    });
  }

  async updateWorkspace(wsId: string, dto: UpdateWorkspaceDto): Promise<WorkspaceSummary> {
    return this.request<WorkspaceSummary>(`/workspaces/${wsId}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    });
  }

  async deleteWorkspace(wsId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/workspaces/${wsId}`, {
      method: 'DELETE',
    });
  }

  async transferWorkspaceOwner(
    wsId: string,
    dto: TransferWorkspaceOwnerDto,
  ): Promise<{ success: boolean; newOwnerId: string }> {
    return this.request<{ success: boolean; newOwnerId: string }>(
      `/workspaces/${wsId}/transfer-owner`,
      {
        method: 'POST',
        body: JSON.stringify(dto),
      },
    );
  }

  async listMembers(wsId: string): Promise<WorkspaceMemberDto[]> {
    return this.request<WorkspaceMemberDto[]>(`/workspaces/${wsId}/members`);
  }

  async addMember(wsId: string, email: string, role: string): Promise<WorkspaceMemberDto> {
    return this.request<WorkspaceMemberDto>(`/workspaces/${wsId}/members`, {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    });
  }

  async updateMemberRole(wsId: string, memberId: string, role: string): Promise<WorkspaceMemberDto> {
    return this.request<WorkspaceMemberDto>(`/workspaces/${wsId}/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  }

  async removeMember(wsId: string, memberId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/workspaces/${wsId}/members/${memberId}`, {
      method: 'DELETE',
    });
  }

  async getTree(wsId: string, signal?: AbortSignal): Promise<DocumentTreeNode[]> {
    return this.request<DocumentTreeNode[]>(`/workspaces/${wsId}/tree`, signal ? { signal } : undefined);
  }

  async getDocument(docId: string): Promise<DocumentDetailResponse> {
    return this.request<DocumentDetailResponse>(`/documents/${docId}`);
  }

  async createDocument(data: CreateDocumentDto): Promise<DocumentDetailResponse> {
    return this.request<DocumentDetailResponse>('/documents', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async duplicateDocument(
    docId: string,
    data: { includeChildren?: boolean; title?: string } = {},
  ): Promise<DocumentDetailResponse> {
    return this.request<DocumentDetailResponse>(`/documents/${docId}/duplicate`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateDocumentTitle(docId: string, title: string): Promise<DocumentDetailResponse> {
    return this.request<DocumentDetailResponse>(`/documents/${docId}/title`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
  }

  async updateDocumentMeta(
    docId: string,
    meta: UpdateDocumentMetaDto,
  ): Promise<DocumentDetailResponse> {
    return this.request<DocumentDetailResponse>(`/documents/${docId}/meta`, {
      method: 'PATCH',
      body: JSON.stringify(meta),
    });
  }

  async moveDocument(
    docId: string,
    data: {
      targetParentId: string | null;
      prevRank?: string;
      nextRank?: string;
    },
  ): Promise<DocumentDetailResponse> {
    return this.request<DocumentDetailResponse>(`/documents/${docId}/move`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async getDocumentAcls(docId: string): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> {
    return this.request(`/documents/${docId}/acls`);
  }

  async setDocumentAcls(docId: string, data: SetAclDto): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> {
    return this.request(`/documents/${docId}/acls`, { method: 'POST', body: JSON.stringify(data) });
  }

  async softDeleteDocument(docId: string): Promise<{ success: boolean; docId: string }> {
    return this.request<{ success: boolean; docId: string }>(`/documents/${docId}`, {
      method: 'DELETE',
    });
  }

  async getTrashList(wsId: string): Promise<TrashItemDto[]> {
    return this.request<TrashItemDto[]>(`/workspaces/${wsId}/trash`);
  }

  async restoreDocument(docId: string): Promise<DocumentDetailResponse> {
    return this.request<DocumentDetailResponse>(`/documents/${docId}/restore`, {
      method: 'POST',
    });
  }

  async purgeDocument(docId: string): Promise<{ success: boolean; docId: string }> {
    return this.request<{ success: boolean; docId: string }>(`/documents/${docId}/purge`, {
      method: 'DELETE',
    });
  }

  async emptyTrash(wsId: string): Promise<{ success: boolean; count: number }> {
    return this.request<{ success: boolean; count: number }>(`/workspaces/${wsId}/trash`, {
      method: 'DELETE',
    });
  }

    async getTags(wsId: string): Promise<TagDto[]> {
    return this.request<TagDto[]>(`/workspaces/${wsId}/tags`);
  }

  async createTag(wsId: string, name: string, color: string): Promise<TagDto> {
    return this.request<TagDto>(`/workspaces/${wsId}/tags`, {
      method: 'POST',
      body: JSON.stringify({ name, color }),
    });
  }

  async updateTag(tagId: string, name: string, color: string): Promise<TagDto> {
    return this.request<TagDto>(`/tags/${tagId}`, { method: 'PATCH', body: JSON.stringify({ name, color }) });
  }

  async deleteTag(tagId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/tags/${tagId}`, {
      method: 'DELETE',
    });
  }

  async attachTag(docId: string, tagId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/documents/${docId}/tags`, {
      method: 'POST',
      body: JSON.stringify({ tagId }),
    });
  }

  async detachTag(docId: string, tagId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/documents/${docId}/tags/${tagId}`, {
      method: 'DELETE',
    });
  }

    async getFavorites(wsId: string): Promise<FavoriteItemDto[]> {
    return this.request<FavoriteItemDto[]>(`/workspaces/${wsId}/favorites`);
  }

  async addFavorite(docId: string): Promise<FavoriteItemDto> {
    return this.request<FavoriteItemDto>(`/documents/${docId}/favorite`, {
      method: 'POST',
    });
  }

  async removeFavorite(docId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/documents/${docId}/favorite`, {
      method: 'DELETE',
    });
  }

  async reorderFavorites(wsId: string, dto: ReorderFavoritesDto): Promise<FavoriteItemDto> {
    return this.request<FavoriteItemDto>(`/workspaces/${wsId}/favorites/reorder`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    });
  }

  async acquireLock(
    docId: string,
    reason?: string,
    reviewAt?: string | null,
  ): Promise<LockDocumentResponse> {
    const body: Record<string, unknown> = {};
    if (reason) body.reason = reason;
    if (reviewAt !== undefined) body.reviewAt = reviewAt;
    return this.request<LockDocumentResponse>(
      `/documents/${docId}/lock`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  async releaseLock(docId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/documents/${docId}/unlock`, {
      method: 'POST',
    });
  }

  async forceUnlock(docId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/documents/${docId}/lock/force-unlock`, {
      method: 'POST',
    });
  }

    async getVersions(docId: string): Promise<DocumentVersionSummary[]> {
    return this.request<DocumentVersionSummary[]>(`/documents/${docId}/versions`);
  }

  async getVersionDetail(docId: string, versionId: string): Promise<DocumentVersionDetail> {
    return this.request<DocumentVersionDetail>(`/documents/${docId}/versions/${versionId}`);
  }

  async createVersion(docId: string, changeNote?: string): Promise<DocumentVersionSummary> {
    return this.request<DocumentVersionSummary>(`/documents/${docId}/versions`, {
      method: 'POST',
      body: JSON.stringify({ changeNote: changeNote || '手动里程碑快照' }),
    });
  }

  async diffVersions(docId: string, baseV: number, targetV: number | 'current'): Promise<VersionDiffResult> {
    return this.request<VersionDiffResult>(`/documents/${docId}/versions/diff?base=${baseV}&target=${targetV}`);
  }

  async restoreVersion(docId: string, versionId: string): Promise<{ newVersion: number }> {
    return this.request<{ newVersion: number }>(`/documents/${docId}/versions/${versionId}/restore`, {
      method: 'POST',
    });
  }

  async getComments(docId: string, signal?: AbortSignal): Promise<CommentDto[]> {
    return this.request<CommentDto[]>(`/documents/${docId}/comments`, signal ? { signal } : undefined);
  }

  async createComment(
    docId: string,
    content: string,
    parentId?: string,
    anchorMarkId?: string | null,
    shareAccessToken?: string,
  ): Promise<CommentDto> {
    return this.request<CommentDto>(`/documents/${docId}/comments`, {
      method: 'POST',
      body: JSON.stringify({
        content,
        parentId,
        anchorMarkId: anchorMarkId || undefined,
        shareAccessToken,
      }),
    });
  }

  async resolveComment(commentId: string, isResolved: boolean): Promise<CommentDto> {
    return this.request<CommentDto>(`/comments/${commentId}/resolve`, {
      method: 'PATCH',
      body: JSON.stringify({ isResolved }),
    });
  }

  async deleteComment(commentId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/comments/${commentId}`, {
      method: 'DELETE',
    });
  }

    async getShares(docId: string): Promise<ShareItemDto[]> {
    return this.request<ShareItemDto[]>(`/documents/${docId}/shares`);
  }

  async createShare(
    docId: string,
    data: CreateShareDto,
  ): Promise<ShareItemDto> {
    return this.request<ShareItemDto>(`/documents/${docId}/shares`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async deleteShare(shareId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/shares/${shareId}`, {
      method: 'DELETE',
    });
  }

  private buildSearchParams(query: SearchQueryDto): string {
    const params = new URLSearchParams();
    if (query.q !== undefined && query.q !== '') params.set('q', query.q);
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.tagId) params.set('tagId', query.tagId);
    if (query.isLocked !== undefined) params.set('isLocked', String(query.isLocked));
    if (query.createdBy) params.set('createdBy', query.createdBy);
    if (query.updatedAfter) params.set('updatedAfter', query.updatedAfter);
    if (query.updatedBefore) params.set('updatedBefore', query.updatedBefore);
    if (query.sort && query.sort !== 'relevance') params.set('sort', query.sort);
    return params.toString();
  }

  async search(wsId: string, query: string | SearchQueryDto): Promise<SearchResultItem[]> {
    if (typeof query === 'string') {
      return this.request<SearchResultItem[]>(
        `/workspaces/${wsId}/search?q=${encodeURIComponent(query)}`,
      );
    }
    const qs = this.buildSearchParams(query);
    return this.request<SearchResultItem[]>(`/workspaces/${wsId}/search${qs ? `?${qs}` : ''}`);
  }

  async searchAllWorkspaces(query: SearchQueryDto): Promise<SearchResultItem[]> {
    const qs = this.buildSearchParams(query);
    return this.request<SearchResultItem[]>(`/search${qs ? `?${qs}` : ''}`);
  }

  async queryKnowledgeReviews(docIds: string[], signal?: AbortSignal): Promise<KnowledgeReviewQueryResponse> {
    return this.request<KnowledgeReviewQueryResponse>('/knowledge-reviews/query', {
      method: 'POST',
      body: JSON.stringify({ docIds }),
      signal,
    });
  }

  async getKnowledgeReview(docId: string, signal?: AbortSignal): Promise<KnowledgeReviewResponse> {
    return this.request<KnowledgeReviewResponse>(
      `/documents/${encodeURIComponent(docId)}/knowledge-review`,
      { signal },
    );
  }

  async assignKnowledgeMaintainer(docId: string, maintainerId: string | null): Promise<KnowledgeReviewResponse> {
    return this.request<KnowledgeReviewResponse>(`/documents/${encodeURIComponent(docId)}/knowledge-review/maintainer`, {
      method: 'PUT',
      body: JSON.stringify({ maintainerId }),
    });
  }

  async recordKnowledgeReview(docId: string, input: RecordKnowledgeReviewInput): Promise<KnowledgeReviewResponse> {
    return this.request<KnowledgeReviewResponse>(`/documents/${encodeURIComponent(docId)}/knowledge-review`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async refreshAccessToken(): Promise<boolean> {
    return this.tryRefreshSession(this.sessionEpoch);
  }

  async exportDoc(docId: string, format: string, retried = false): Promise<Blob> {
    const epoch = this.sessionEpoch;
    const dispatchedToken = this.token;
    const url = `${API_BASE_URL}/documents/${docId}/export?format=${format}`;
    const headers: Record<string, string> = {};
    if (dispatchedToken) {
      headers['Authorization'] = `Bearer ${dispatchedToken}`;
    }
    const res = await fetch(url, { headers });
    if (
      res.status === 401 &&
      !retried &&
      epoch === this.sessionEpoch &&
      this.refreshToken
    ) {
      const alreadyRotated = Boolean(this.token && dispatchedToken !== this.token);
      const refreshed = alreadyRotated || await this.tryRefreshSession(epoch);
      if (refreshed && epoch === this.sessionEpoch) {
        return this.exportDoc(docId, format, true);
      }
    }
    if (!res.ok) {
      if (res.status === 401) throw new ApiRequestError('登录已失效，请重新登录', 401);
      if (res.status === 403) throw new ApiRequestError('没有导出该文档的权限', 403);
      let rawMessage: unknown = undefined;
      try {
        const errJson = await res.json();
        rawMessage = errJson?.message ?? errJson?.error;
      } catch {
        // fallback cleanly for binary/proxy error payloads
      }
      const retryAfterSeconds = parseRetryAfterHeader(res.headers?.get?.('retry-after'));
      throw new ApiRequestError(
        formatApiErrorMessage(
          { status: res.status, message: rawMessage, retryAfterSeconds },
          `服务器返回错误（${res.status}）`,
        ),
        res.status,
        retryAfterSeconds,
      );
    }
    return await res.blob();
  }

    async getAuditLogs(
    wsId: string,
    query?: {
      docId?: string;
      action?: string;
      startAt?: string;
      endAt?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<AuditLogDto[]> {
    const params = new URLSearchParams();
    if (query?.docId) params.append('docId', query.docId);
    if (query?.action) params.append('action', query.action);
    if (query?.limit !== undefined) params.append('limit', String(query.limit));
    if (query?.offset !== undefined) params.append('offset', String(query.offset));
    if (query?.startAt) params.set('startAt', query.startAt);
    if (query?.endAt) params.set('endAt', query.endAt);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<AuditLogDto[]>(`/workspaces/${wsId}/audit-logs${qs}`);
  }

  async getDocumentAuditLogs(docId: string, limit = 50, offset = 0): Promise<AuditLogDto[]> {
    return this.request<AuditLogDto[]>(
      `/documents/${docId}/audit-logs?limit=${limit}&offset=${offset}`,
    );
  }

  async getDocumentAttachments(docId: string): Promise<AttachmentDto[]> {
    return this.request<AttachmentDto[]>(`/documents/${docId}/attachments`);
  }

    async getWorkspaceStorageStats(wsId: string): Promise<WorkspaceStorageStatsDto> {
    return this.request<WorkspaceStorageStatsDto>(`/workspaces/${wsId}/attachments/stats`);
  }

  async getWorkspaceAttachments(
    wsId: string,
    query?: WorkspaceAttachmentQueryDto,
  ): Promise<AttachmentDto[]> {
    const params = new URLSearchParams();
    if (query?.search) params.append('search', query.search);
    if (query?.category && query.category !== 'all') params.append('category', query.category);
    if (query?.scope && query.scope !== 'all') params.append('scope', query.scope);
    if (query?.uploaderId) params.append('uploaderId', query.uploaderId);
    if (query?.limit !== undefined) params.append('limit', String(query.limit));
    if (query?.offset !== undefined) params.append('offset', String(query.offset));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<AttachmentDto[]>(`/workspaces/${wsId}/attachments${qs}`);
  }

  async listWorkspaceTemplates(wsId: string): Promise<WorkspaceTemplateDto[]> {
    return this.request<WorkspaceTemplateDto[]>(`/workspaces/${wsId}/templates`);
  }

  async createWorkspaceTemplate(
    wsId: string,
    dto: CreateWorkspaceTemplateDto,
  ): Promise<WorkspaceTemplateDto> {
    return this.request<WorkspaceTemplateDto>(`/workspaces/${wsId}/templates`, {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  async updateWorkspaceTemplate(
    wsId: string,
    templateId: string,
    dto: UpdateWorkspaceTemplateDto,
  ): Promise<WorkspaceTemplateDto> {
    return this.request<WorkspaceTemplateDto>(`/workspaces/${wsId}/templates/${templateId}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    });
  }

  async deleteWorkspaceTemplate(
    wsId: string,
    templateId: string,
  ): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/workspaces/${wsId}/templates/${templateId}`, {
      method: 'DELETE',
    });
  }

  async deleteAttachment(attId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/attachments/${attId}`, {
      method: 'DELETE',
    });
  }

  async getAttachmentDownloadUrl(attId: string): Promise<{ downloadUrl: string; filename: string }> {
    const res = await this.request<{ downloadUrl: string; filename: string }>(`/attachments/${attId}/download`);
    return {
      downloadUrl: resolveApiAssetUrl(res.downloadUrl, API_BASE_URL),
      filename: res.filename,
    };
  }

  async presignUpload(dto: PresignUploadDto): Promise<PresignUploadResponse> {
    return this.request<PresignUploadResponse>('/attachments/presign-upload', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  async confirmUpload(dto: ConfirmUploadDto): Promise<AttachmentDto> {
    return this.request<AttachmentDto>('/attachments/confirm', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  /** 上传文档附件，普通文件在下载时再申请临时地址。 */
  async uploadAttachment(
    file: File | Blob,
    workspaceId?: string,
    docId?: string,
    customFilename?: string,
  ): Promise<{ attachmentId: string; filename: string; isExisted: boolean }> {
    const filename = customFilename || (file instanceof File ? file.name : 'attachment');
    const mimeType = file.type || 'application/octet-stream';
    const sha256 = await computeFileSha256(file);

    const presignRes = await this.presignUpload({
      workspaceId,
      docId,
      filename,
      mimeType,
      fileSize: file.size,
      fileSha256: sha256,
    });

    if (presignRes.isHitDeduplication) {
      return {
        attachmentId: presignRes.attachmentId,
        filename,
        isExisted: true,
      };
    }

    if (!presignRes.uploadUrl) {
      throw new Error('未获取到有效上传地址');
    }

    const uploadTarget = resolveApiAssetUrl(presignRes.uploadUrl, API_BASE_URL);
    const uploadRes = await fetch(uploadTarget, {
      method: 'PUT',
      body: file,
      headers: {
        'Content-Type': mimeType,
      },
    });

    if (!uploadRes.ok) {
      let detail = '';
      try {
        const errJson = await uploadRes.json();
        detail = formatApiErrorMessage(
          { status: uploadRes.status, message: errJson?.message ?? errJson?.error },
          '',
        );
      } catch {
        detail = '';
      }
      throw new Error(detail || `上传附件失败: HTTP ${uploadRes.status}`);
    }

    const attachment = await this.confirmUpload({
      attachmentId: presignRes.attachmentId,
    });

    return {
      attachmentId: attachment.id,
      filename: attachment.filename,
      isExisted: false,
    };
  }

  async uploadImagePipeline(
    file: File | Blob,
    workspaceId?: string,
    docId?: string,
    customFilename?: string,
  ): Promise<{ fileUrl: string; attachmentId: string; filename: string; isExisted: boolean }> {
    const filename = customFilename || (file instanceof File ? file.name : 'pasted-image.png');
    const attachment = await this.uploadAttachment(file, workspaceId, docId, filename);
    const { downloadUrl } = await this.getAttachmentDownloadUrl(attachment.attachmentId);
    return { ...attachment, fileUrl: downloadUrl };
  }
}

export const apiClient = new ApiClient();
