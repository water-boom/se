import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  SyncNoteClient,
  SyncNoteApiError,
  createSyncNoteMcpServer,
  registerSyncNoteTools,
} from '../src/index.js';
import type {
  WorkspaceSummary,
  DocumentTreeNode,
  DocumentDetailResponse,
  LockDocumentResponse,
  SearchResultItem,
} from '../src/index.js';

describe('SyncNoteClient (HTTP & Authentication)', () => {
  const mockBaseUrl = 'http://api.syncnote.test';
  const mockToken = 'jwt-mock-token-xyz';

  let mockFetch: ReturnType<typeof vi.fn>;
  let client: SyncNoteClient;

  beforeEach(() => {
    mockFetch = vi.fn();
    client = new SyncNoteClient({
      baseUrl: mockBaseUrl,
      token: mockToken,
      fetchFn: mockFetch as unknown as typeof fetch,
    });
  });

  it('normalizes base URL and sets default headers including Bearer token', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 0,
          message: 'success',
          data: [{ id: 'ws-1', name: 'Dev Team', slug: 'dev', role: 'OWNER' }],
          timestamp: Date.now(),
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const workspaces = await client.listWorkspaces();
    expect(workspaces).toHaveLength(1);
    expect(workspaces[0]?.name).toBe('Dev Team');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [callUrl, callOptions] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(callUrl).toBe('http://api.syncnote.test/api/v1/workspaces');
    expect(callOptions.method).toBe('GET');
    expect((callOptions.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${mockToken}`);
  });

  it('allows dynamic token updates via setToken and getToken', async () => {
    expect(client.getToken()).toBe(mockToken);

    client.setToken('new-token-123');
    expect(client.getToken()).toBe('new-token-123');

    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 0, data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await client.listWorkspaces();
    const [, callOptions] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect((callOptions.headers as Record<string, string>)['Authorization']).toBe('Bearer new-token-123');
  });

  it('retrieves document hierarchy with getPageTree', async () => {
    const mockTree: DocumentTreeNode[] = [
      {
        id: 'doc-1',
        workspaceId: 'ws-1',
        parentId: null,
        title: 'Root Document',
        rank: '0|hzzzzz:',
        isLocked: false,
        lockedBy: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        children: [
          {
            id: 'doc-2',
            workspaceId: 'ws-1',
            parentId: 'doc-1',
            title: 'Child Document',
            rank: '0|hzzzzz:0|hzzzzz:',
            isLocked: true,
            lockedBy: 'user-2',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      },
    ];

    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 0, data: mockTree }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const tree = await client.getPageTree('ws-1');
    expect(tree).toHaveLength(1);
    expect(tree[0]?.title).toBe('Root Document');
    expect(tree[0]?.children?.[0]?.title).toBe('Child Document');

    const [callUrl] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(callUrl).toBe('http://api.syncnote.test/api/v1/workspaces/ws-1/tree');
  });

  it('reads document content and metadata with readDocument', async () => {
    const mockDoc: DocumentDetailResponse = {
      id: 'doc-1',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-1',
      rank: '0|hzzzzz:',
      title: 'Architecture Spec',
      contentAst: { type: 'doc', content: [] },
      contentMd: '# Architecture Spec\n\nContent here.',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user-1',
      effectivePermission: 'EDIT' as any,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 0, data: mockDoc }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const doc = await client.readDocument('doc-1');
    expect(doc.id).toBe('doc-1');
    expect(doc.title).toBe('Architecture Spec');
    expect(doc.contentMd).toContain('# Architecture Spec');

    const [callUrl] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(callUrl).toBe('http://api.syncnote.test/api/v1/documents/doc-1');
  });

  it('acquires 60s lease lock with acquireLeaseLock', async () => {
    const mockLock: LockDocumentResponse = {
      docId: 'doc-1',
      isLocked: true,
      lockedBy: 'user-agent-1',
      lockedAt: new Date().toISOString(),
      expiresInSeconds: 60,
    };

    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 0, data: mockLock }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const lock = await client.acquireLeaseLock('doc-1');
    expect(lock.isLocked).toBe(true);
    expect(lock.expiresInSeconds).toBe(60);
    expect(lock.lockedBy).toBe('user-agent-1');

    const [callUrl, callOptions] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(callUrl).toBe('http://api.syncnote.test/api/v1/documents/doc-1/lock');
    expect(callOptions.method).toBe('POST');
  });

  it('releases lease lock with releaseLeaseLock', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 0, data: { success: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const res = await client.releaseLeaseLock('doc-1');
    expect(res.success).toBe(true);

    const [callUrl, callOptions] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(callUrl).toBe('http://api.syncnote.test/api/v1/documents/doc-1/unlock');
    expect(callOptions.method).toBe('POST');
  });

  it('searches workspace documents with searchWorkspace', async () => {
    const mockResults: SearchResultItem[] = [
      {
        id: 'doc-1',
        title: 'Project Roadmap',
        snippet: 'Roadmap for Q4',
        updatedAt: new Date().toISOString(),
      },
    ];

    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 0, data: mockResults }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const results = await client.searchWorkspace('ws-1', 'Roadmap', 10);
    expect(results).toHaveLength(1);
    expect(results[0]?.title).toBe('Project Roadmap');

    const [callUrl] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(callUrl).toBe('http://api.syncnote.test/api/v1/workspaces/ws-1/search?q=Roadmap&limit=10');
  });

  it('handles HTTP error responses and throws SyncNoteApiError with details', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          statusCode: 409,
          message: '当前文档已被他人锁定',
          code: 409,
        }),
        {
          status: 409,
          statusText: 'Conflict',
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    await expect(client.acquireLeaseLock('doc-locked')).rejects.toThrowError(SyncNoteApiError);

    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          statusCode: 404,
          message: '文档记录不存在或已被删除',
        }),
        {
          status: 404,
          statusText: 'Not Found',
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    try {
      await client.readDocument('doc-not-found');
    } catch (err: any) {
      expect(err).toBeInstanceOf(SyncNoteApiError);
      expect(err.status).toBe(404);
      expect(err.message).toContain('文档记录不存在或已被删除');
    }
  });

  it('validates client method inputs when required arguments are empty', async () => {
    await expect(client.getPageTree('')).rejects.toThrow('workspaceId is required');
    await expect(client.readDocument('')).rejects.toThrow('documentId is required');
    await expect(client.acquireLeaseLock('')).rejects.toThrow('documentId is required');
    await expect(client.releaseLeaseLock('')).rejects.toThrow('documentId is required');
    await expect(client.searchWorkspace('', 'query')).rejects.toThrow('workspaceId is required');
    await expect(client.searchWorkspace('ws-1', '')).rejects.toThrow('query keyword is required');
  });
});

describe('SyncNote MCP Server & Tools Integration (via InMemoryTransport)', () => {
  let mcpServer: any;
  let mcpClient: Client;
  let mockFetch: ReturnType<typeof vi.fn>;
  let syncNoteClient: SyncNoteClient;

  beforeEach(async () => {
    mockFetch = vi.fn();
    syncNoteClient = new SyncNoteClient({
      baseUrl: 'http://localhost:3000',
      token: 'test-agent-jwt',
      fetchFn: mockFetch as unknown as typeof fetch,
    });

    mcpServer = createSyncNoteMcpServer({
      client: syncNoteClient,
      serverInfo: { name: 'syncnote-test-mcp', version: '1.0.0' },
    });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await mcpServer.connect(serverTransport);

    mcpClient = new Client(
      { name: 'test-agent-client', version: '1.0.0' },
      { capabilities: {} },
    );
    await mcpClient.connect(clientTransport);
  });

  afterEach(async () => {
    await mcpClient.close();
    await mcpServer.close();
  });

  it('registers all 6 standard core tools in MCP listTools', async () => {
    const toolList = await mcpClient.listTools();
    const names = toolList.tools.map((t) => t.name);

    expect(names).toContain('list_workspaces');
    expect(names).toContain('get_page_tree');
    expect(names).toContain('read_document');
    expect(names).toContain('acquire_lease_lock');
    expect(names).toContain('release_lease_lock');
    expect(names).toContain('search_workspace');
    expect(names).toHaveLength(6);

    const readDocTool = toolList.tools.find((t) => t.name === 'read_document');
    expect(readDocTool?.description).toContain('Get document content');
    expect(readDocTool?.inputSchema?.properties).toHaveProperty('documentId');
  });

  it('executes list_workspaces tool successfully', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 0,
          data: [
            { id: 'ws-1', name: 'Engineering', slug: 'eng', role: 'ADMIN' },
            { id: 'ws-2', name: 'Design', slug: 'design', role: 'VIEWER' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await mcpClient.callTool({
      name: 'list_workspaces',
      arguments: {},
    });

    expect(result.isError).toBeFalsy();
    expect(result.content).toHaveLength(1);
    const content = result.content[0] as { type: string; text: string };
    expect(content.type).toBe('text');

    const parsed = JSON.parse(content.text);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].name).toBe('Engineering');
  });

  it('executes get_page_tree tool successfully', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 0,
          data: [
            {
              id: 'doc-root',
              workspaceId: 'ws-1',
              title: 'Welcome Guide',
              parentId: null,
              rank: '0|hzzzzz:',
              children: [],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await mcpClient.callTool({
      name: 'get_page_tree',
      arguments: { workspaceId: 'ws-1' },
    });

    expect(result.isError).toBeFalsy();
    const content = result.content[0] as { type: string; text: string };
    const parsed = JSON.parse(content.text);
    expect(parsed[0].title).toBe('Welcome Guide');
  });

  it('executes read_document tool successfully', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 0,
          data: {
            id: 'doc-999',
            workspaceId: 'ws-1',
            title: 'Design Specs',
            contentMd: '# Title\nDetailed content.',
            contentAst: { type: 'doc' },
            currentVersion: 3,
            isLocked: false,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await mcpClient.callTool({
      name: 'read_document',
      arguments: { documentId: 'doc-999' },
    });

    expect(result.isError).toBeFalsy();
    const content = result.content[0] as { type: string; text: string };
    const parsed = JSON.parse(content.text);
    expect(parsed.id).toBe('doc-999');
    expect(parsed.contentMd).toContain('# Title');
  });

  it('executes acquire_lease_lock tool and returns 60s lease info', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 0,
          data: {
            docId: 'doc-999',
            isLocked: true,
            lockedBy: 'agent-alice',
            lockedAt: new Date().toISOString(),
            expiresInSeconds: 60,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await mcpClient.callTool({
      name: 'acquire_lease_lock',
      arguments: { documentId: 'doc-999' },
    });

    expect(result.isError).toBeFalsy();
    const content = result.content[0] as { type: string; text: string };
    const parsed = JSON.parse(content.text);
    expect(parsed.isLocked).toBe(true);
    expect(parsed.expiresInSeconds).toBe(60);
    expect(parsed.lockedBy).toBe('agent-alice');
  });

  it('executes release_lease_lock tool successfully', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 0,
          data: { success: true },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await mcpClient.callTool({
      name: 'release_lease_lock',
      arguments: { documentId: 'doc-999' },
    });

    expect(result.isError).toBeFalsy();
    const content = result.content[0] as { type: string; text: string };
    const parsed = JSON.parse(content.text);
    expect(parsed.success).toBe(true);
  });

  it('executes search_workspace tool with query and limit', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 0,
          data: [
            { id: 'doc-1', title: 'System Architecture', snippet: 'High level architecture' },
            { id: 'doc-2', title: 'Database Schema', snippet: '13 physical tables' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await mcpClient.callTool({
      name: 'search_workspace',
      arguments: { workspaceId: 'ws-1', query: 'Schema', limit: 5 },
    });

    expect(result.isError).toBeFalsy();
    const content = result.content[0] as { type: string; text: string };
    const parsed = JSON.parse(content.text);
    expect(parsed).toHaveLength(2);
    expect(parsed[1].title).toBe('Database Schema');

    const [callUrl] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(callUrl).toContain('q=Schema');
    expect(callUrl).toContain('limit=5');
  });

  it('returns isError: true when backend API fails (e.g. 409 Conflict / document locked)', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          statusCode: 409,
          message: '当前文档已被他人锁定',
        }),
        { status: 409, statusText: 'Conflict', headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await mcpClient.callTool({
      name: 'acquire_lease_lock',
      arguments: { documentId: 'doc-locked' },
    });

    expect(result.isError).toBe(true);
    const content = result.content[0] as { type: string; text: string };
    expect(content.text).toContain('当前文档已被他人锁定');
  });

  it('returns isError: true when document is not found (404)', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          statusCode: 404,
          message: '文档记录不存在或已被删除',
        }),
        { status: 404, statusText: 'Not Found', headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await mcpClient.callTool({
      name: 'read_document',
      arguments: { documentId: 'non-existent' },
    });

    expect(result.isError).toBe(true);
    const content = result.content[0] as { type: string; text: string };
    expect(content.text).toContain('文档记录不存在或已被删除');
  });
});
