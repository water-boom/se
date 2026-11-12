import type {
  WorkspaceSummary,
  DocumentTreeNode,
  DocumentDetailResponse,
  LockDocumentResponse,
  SearchResultItem,
  ApiResponse,
} from '@syncnote/shared';

export interface SyncNoteClientConfig {
  /**
   * Base URL of the SyncNote backend API.
   * Defaults to process.env.SYNCNOTE_API_URL or 'http://localhost:3000'.
   */
  baseUrl?: string;

  /**
   * Bearer token for authenticating requests.
   * Defaults to process.env.SYNCNOTE_TOKEN or process.env.SYNCNOTE_API_TOKEN.
   */
  token?: string;

  /**
   * Optional custom fetch implementation (useful for tests and mocking).
   */
  fetchFn?: typeof fetch;
}

export interface CreateMcpServerOptions {
  /**
   * Custom or existing SyncNoteClient instance.
   */
  client?: any;

  /**
   * Configuration options used when creating a new SyncNoteClient instance.
   */
  clientConfig?: SyncNoteClientConfig;

  /**
   * Metadata for the MCP server.
   */
  serverInfo?: {
    name?: string;
    version?: string;
  };
}

export type {
  WorkspaceSummary,
  DocumentTreeNode,
  DocumentDetailResponse,
  LockDocumentResponse,
  SearchResultItem,
  ApiResponse,
};
