import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  SyncNoteClient,
  SyncNoteApiError,
  createSyncNoteMcpServer,
} from '../src/index.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { DocumentTreeNode, SearchResultItem } from '../src/index.js';

describe('Deep & Robustness Test Suite: MCP Server & Error Matrix', () => {
  const mockBaseUrl = 'http://api.syncnote.test';
  const mockToken = 'mock-agent-bearer-token';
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

  describe('1. Comprehensive HTTP Error Code Mapping', () => {
    const errorCases = [
      { status: 400, message: 'Invalid document ID format' },
      { status: 401, message: 'Bearer token expired or invalid' },
      { status: 403, message: 'Insufficient workspace permissions' },
      { status: 404, message: 'Document does not exist or has been trashed' },
      { status: 409, message: 'Document already locked by another active session' },
      { status: 429, message: 'Rate limit exceeded: please backoff' },
      { status: 500, message: 'Internal Server Error: database connection timeout' },
      { status: 503, message: 'Service Unavailable: search index temporarily offline' },
    ];

    for (const testCase of errorCases) {
      it(`maps HTTP ${testCase.status} to SyncNoteApiError with correct status and message`, async () => {
        mockFetch.mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              code: testCase.status,
              message: testCase.message,
              data: null,
            }),
            {
              status: testCase.status,
              headers: { 'Content-Type': 'application/json' },
            },
          ),
        );

        await expect(client.readDocument('doc-test-error')).rejects.toThrow(
          SyncNoteApiError,
        );

        mockFetch.mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              code: testCase.status,
              message: testCase.message,
            }),
            {
              status: testCase.status,
              headers: { 'Content-Type': 'application/json' },
            },
          ),
        );

        try {
          await client.readDocument('doc-test-error');
        } catch (err) {
          expect(err).toBeInstanceOf(SyncNoteApiError);
          const apiErr = err as SyncNoteApiError;
          expect(apiErr.status).toBe(testCase.status);
          expect(apiErr.message).toContain(testCase.message);
        }
      });
    }

    it('handles unexpected non-JSON response bodies (e.g. Nginx 502 HTML bad gateway)', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('<html><body>502 Bad Gateway</body></html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
      );

      await expect(client.listWorkspaces()).rejects.toThrow(SyncNoteApiError);
    });
  });

  describe('2. Distributed Lease Lock Contention & Expiration', () => {
    it('handles lease lock conflict when document is already locked by another agent', async () => {
      // First attempt: Lock held by user-alice
      mockFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 409,
            message: 'Document doc-critical is locked by user-alice',
            data: {
              isLocked: true,
              lockedBy: 'user-alice',
              expiresAt: new Date(Date.now() + 45000).toISOString(),
            },
          }),
          {
            status: 409,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );

      await expect(client.acquireLeaseLock('doc-critical')).rejects.toThrow(
        /locked by user-alice/,
      );
    });

    it('successfully acquires and releases lock across multiple documents in sequence', async () => {
      const docIds = ['doc-batch-1', 'doc-batch-2', 'doc-batch-3'];

      for (const id of docIds) {
        // Lock mock
        mockFetch.mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              code: 0,
              data: {
                isLocked: true,
                lockedBy: 'current-agent',
                expiresAt: new Date(Date.now() + 60000).toISOString(),
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );

        const lockRes = await client.acquireLeaseLock(id);
        expect(lockRes.isLocked).toBe(true);

        // Release mock
        mockFetch.mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              code: 0,
              data: { isLocked: false, lockedBy: null },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );

        const releaseRes = await client.releaseLeaseLock(id);
        expect(releaseRes.isLocked).toBe(false);
      }

      expect(mockFetch).toHaveBeenCalledTimes(6);
    });
  });

  describe('3. Deep Document Hierarchy & Large Search Result Sets', () => {
    it('processes deeply nested page trees (5 levels deep) correctly', async () => {
      const deepTree: DocumentTreeNode = {
        id: 'node-l1',
        workspaceId: 'ws-1',
        parentId: null,
        title: 'Level 1: Root',
        rank: '0|hzzzzz:',
        isLocked: false,
        lockedBy: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        children: [
          {
            id: 'node-l2',
            workspaceId: 'ws-1',
            parentId: 'node-l1',
            title: 'Level 2: Section',
            rank: '0|hzzzzz:0|hzzzzz:',
            isLocked: false,
            lockedBy: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            children: [
              {
                id: 'node-l3',
                workspaceId: 'ws-1',
                parentId: 'node-l2',
                title: 'Level 3: Chapter',
                rank: '0|hzzzzz:0|hzzzzz:0|hzzzzz:',
                isLocked: false,
                lockedBy: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                children: [
                  {
                    id: 'node-l4',
                    workspaceId: 'ws-1',
                    parentId: 'node-l3',
                    title: 'Level 4: Article',
                    rank: '0|hzzzzz:0|hzzzzz:0|hzzzzz:0|hzzzzz:',
                    isLocked: false,
                    lockedBy: null,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    children: [
                      {
                        id: 'node-l5',
                        workspaceId: 'ws-1',
                        parentId: 'node-l4',
                        title: 'Level 5: Sub-clause',
                        rank: '0|hzzzzz:0|hzzzzz:0|hzzzzz:0|hzzzzz:0|hzzzzz:',
                        isLocked: false,
                        lockedBy: null,
                        createdAt: new Date().toISOString(),
                        updatedAt: new Date().toISOString(),
                        children: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };

      mockFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 0,
            data: [deepTree],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      const tree = await client.getPageTree('ws-1');
      expect(tree).toHaveLength(1);
      expect(tree[0]?.children?.[0]?.children?.[0]?.children?.[0]?.children?.[0]?.title).toBe('Level 5: Sub-clause');
    });

    it('handles search queries containing punctuation, unicode, quotes, and emoji', async () => {
      const searchItems: SearchResultItem[] = [
        {
          id: 'doc-search-1',
          workspaceId: 'ws-1',
          title: '🚀 空间架构与微服务规划 (v2.0)',
          snippet: '针对 **高可用分布式锁** 与 <em>Yjs</em> 协同进行设计...',
          updatedAt: new Date().toISOString(),
        },
      ];

      mockFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 0,
            data: searchItems,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      const complexQuery = '🚀 "微服务规划" & (分布式锁 | Yjs)';
      const results = await client.searchWorkspace('ws-1', complexQuery);

      expect(results).toHaveLength(1);
      expect(results[0]?.title).toContain('🚀 空间架构与微服务规划');

      // Verify URL encoding of special query parameters
      const [calledUrl] = mockFetch.mock.calls[0] as [string, RequestInit];
      expect(calledUrl).toContain('q=');
      expect(calledUrl).toContain(new URLSearchParams({ q: complexQuery }).toString());
    });

    it('returns empty array cleanly when search yields no matches', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 0,
            data: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      const results = await client.searchWorkspace('ws-1', 'nonexistent_term_xyz_12345');
      expect(results).toEqual([]);
    });
  });

  describe('4. Full MCP Protocol Wire Transport via Client/Server In-Memory Transport', () => {
    it('executes MCP tool call search_workspace through MCP protocol client with parameter validation', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 0,
            data: [
              {
                id: 'doc-mcp-test',
                workspaceId: 'ws-mcp-1',
                title: 'MCP Integration Guide',
                snippet: 'Connecting external agents to SyncNote knowledge base...',
                updatedAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      const server = createSyncNoteMcpServer({ client });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

      await server.connect(serverTransport);
      const mcpClient = new Client({ name: 'test-mcp-client', version: '1.0.0' }, { capabilities: {} });
      await mcpClient.connect(clientTransport);

      const toolResult = await mcpClient.callTool({
        name: 'search_workspace',
        arguments: {
          workspaceId: 'ws-mcp-1',
          query: 'MCP Integration',
        },
      });

      expect(toolResult.isError).toBeFalsy();
      const content = toolResult.content as Array<{ type: string; text: string }>;
      expect(content[0]?.type).toBe('text');
      const parsedData = JSON.parse(content[0]!.text);
      expect(parsedData).toHaveLength(1);
      expect(parsedData[0].title).toBe('MCP Integration Guide');

      await mcpClient.close();
      await server.close();
    });
  });
});
