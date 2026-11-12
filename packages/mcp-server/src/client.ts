import type {
  SyncNoteClientConfig,
  WorkspaceSummary,
  DocumentTreeNode,
  DocumentDetailResponse,
  LockDocumentResponse,
  SearchResultItem,
  ApiResponse,
} from './types.js';

export class SyncNoteApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly responseBody?: unknown,
  ) {
    super(message);
    this.name = 'SyncNoteApiError';
  }
}

export class SyncNoteClient {
  private apiBaseUrl: string;
  private token: string;
  private fetchFn: typeof fetch;

  constructor(config: SyncNoteClientConfig = {}) {
    const rawBaseUrl =
      config.baseUrl ||
      (typeof process !== 'undefined' && process.env?.SYNCNOTE_API_URL) ||
      'http://localhost:3000';

    this.apiBaseUrl = this.normalizeApiBaseUrl(rawBaseUrl);

    this.token =
      config.token ||
      (typeof process !== 'undefined' &&
        (process.env?.SYNCNOTE_TOKEN || process.env?.SYNCNOTE_API_TOKEN)) ||
      '';

    this.fetchFn =
      config.fetchFn ??
      (typeof fetch !== 'undefined'
        ? fetch.bind(globalThis)
        : (globalThis as any).fetch?.bind(globalThis));
  }

  private normalizeApiBaseUrl(url: string): string {
    const trimmed = url.trim().replace(/\/+$/, '');
    if (trimmed.endsWith('/api/v1')) {
      return trimmed;
    }
    return `${trimmed}/api/v1`;
  }

  public setToken(token: string): void {
    this.token = token;
  }

  public getToken(): string {
    return this.token;
  }

  public setBaseUrl(url: string): void {
    this.apiBaseUrl = this.normalizeApiBaseUrl(url);
  }

  public getBaseUrl(): string {
    return this.apiBaseUrl;
  }

  public async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const url = `${this.apiBaseUrl}${normalizedEndpoint}`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    const response = await this.fetchFn(url, {
      ...options,
      headers,
    });

    if (!response.ok) {
      let errorMessage = `HTTP error ${response.status}: ${response.statusText}`;
      let errorBody: unknown = undefined;

      try {
        const json: any = await response.json();
        errorBody = json;
        if (json && typeof json === 'object') {
          if (typeof json.message === 'string') {
            errorMessage = json.message;
          } else if (Array.isArray(json.message)) {
            errorMessage = json.message.join('; ');
          } else if (json.error && typeof json.error === 'string') {
            errorMessage = json.error;
          }
        }
      } catch {
        // Fallback to text or default message if body is not JSON
        try {
          const text = await response.text();
          if (text) errorMessage = text;
        } catch {
          // Ignore secondary read failure
        }
      }

      throw new SyncNoteApiError(errorMessage, response.status, errorBody);
    }

    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      const json = await response.json();
      // Handle standard ApiResponse<T> envelope format { code: 0, message: 'success', data: ... }
      if (
        json &&
        typeof json === 'object' &&
        'code' in json &&
        'data' in json
      ) {
        return (json as ApiResponse<T>).data;
      }
      return json as T;
    }

    return (await response.text()) as unknown as T;
  }

  /**
   * 1. list_workspaces: retrieve accessible workspaces
   */
  public async listWorkspaces(): Promise<WorkspaceSummary[]> {
    return this.request<WorkspaceSummary[]>('/workspaces', {
      method: 'GET',
    });
  }

  /**
   * 2. get_page_tree: get document hierarchy for workspace
   */
  public async getPageTree(workspaceId: string): Promise<DocumentTreeNode[]> {
    if (!workspaceId) {
      throw new Error('workspaceId is required');
    }
    return this.request<DocumentTreeNode[]>(`/workspaces/${encodeURIComponent(workspaceId)}/tree`, {
      method: 'GET',
    });
  }

  /**
   * 3. read_document: get document content and metadata
   */
  public async readDocument(documentId: string): Promise<DocumentDetailResponse> {
    if (!documentId) {
      throw new Error('documentId is required');
    }
    return this.request<DocumentDetailResponse>(`/documents/${encodeURIComponent(documentId)}`, {
      method: 'GET',
    });
  }

  /**
   * 4. acquire_lease_lock: acquire 60s distributed Redis lock
   */
  public async acquireLeaseLock(documentId: string): Promise<LockDocumentResponse> {
    if (!documentId) {
      throw new Error('documentId is required');
    }
    return this.request<LockDocumentResponse>(`/documents/${encodeURIComponent(documentId)}/lock`, {
      method: 'POST',
    });
  }

  /**
   * 5. release_lease_lock: release document lock
   */
  public async releaseLeaseLock(documentId: string): Promise<{ success: boolean }> {
    if (!documentId) {
      throw new Error('documentId is required');
    }
    return this.request<{ success: boolean }>(`/documents/${encodeURIComponent(documentId)}/unlock`, {
      method: 'POST',
    });
  }

  /**
   * 6. search_workspace: query workspace with keyword/filter
   */
  public async searchWorkspace(
    workspaceId: string,
    query: string,
    limit?: number,
  ): Promise<SearchResultItem[]> {
    if (!workspaceId) {
      throw new Error('workspaceId is required');
    }
    if (!query) {
      throw new Error('query keyword is required');
    }
    const params = new URLSearchParams();
    params.set('q', query);
    if (typeof limit === 'number') {
      params.set('limit', String(limit));
    }
    return this.request<SearchResultItem[]>(
      `/workspaces/${encodeURIComponent(workspaceId)}/search?${params.toString()}`,
      {
        method: 'GET',
      },
    );
  }
}
