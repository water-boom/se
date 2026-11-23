import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { SyncNoteClient } from './client.js';

/**
 * Register core SyncNote tools to an MCP server instance.
 */
export function registerSyncNoteTools(server: McpServer, client: SyncNoteClient): void {
  /** 查询当前授权用户可访问的工作区列表。 */
  server.tool(
    'list_workspaces',
    'Retrieve accessible workspaces for the authenticated user in SyncNote',
    {},
    async () => {
      try {
        const workspaces = await client.listWorkspaces();
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(workspaces, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error: ${error?.message || String(error)}`,
            },
          ],
          isError: true,
        };
      }
    },
  );

  /** 获取指定工作区的文档层级树。 */
  server.tool(
    'get_page_tree',
    'Get the document hierarchy / page tree structure for a given workspace',
    {
      workspaceId: z.string().describe('The UUID of the workspace'),
    },
    async ({ workspaceId }) => {
      try {
        const tree = await client.getPageTree(workspaceId);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(tree, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error: ${error?.message || String(error)}`,
            },
          ],
          isError: true,
        };
      }
    },
  );

  /** 读取文档详情与富文本内容。 */
  server.tool(
    'read_document',
    'Get document content (Markdown and AST) and metadata for a document',
    {
      documentId: z.string().describe('The UUID of the document to read'),
    },
    async ({ documentId }) => {
      try {
        const doc = await client.readDocument(documentId);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(doc, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error: ${error?.message || String(error)}`,
            },
          ],
          isError: true,
        };
      }
    },
  );

  /** 申请文档排他租约锁。 */
  server.tool(
    'acquire_lease_lock',
    'Acquire a 60-second distributed Redis lease lock on a document for exclusive editing',
    {
      documentId: z.string().describe('The UUID of the document to lock'),
    },
    async ({ documentId }) => {
      try {
        const lock = await client.acquireLeaseLock(documentId);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(lock, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error: ${error?.message || String(error)}`,
            },
          ],
          isError: true,
        };
      }
    },
  );

  /** 释放文档排他租约锁。 */
  server.tool(
    'release_lease_lock',
    'Release a 60-second distributed document lease lock',
    {
      documentId: z.string().describe('The UUID of the document to unlock'),
    },
    async ({ documentId }) => {
      try {
        const result = await client.releaseLeaseLock(documentId);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error: ${error?.message || String(error)}`,
            },
          ],
          isError: true,
        };
      }
    },
  );

  /** 在工作区范围内执行全文检索。 */
  server.tool(
    'search_workspace',
    'Search workspace documents by keyword query with full-text search and ACL filtering',
    {
      workspaceId: z.string().describe('The UUID of the workspace to search'),
      query: z.string().describe('Search query keyword or phrase'),
      limit: z.number().optional().describe('Maximum number of search results to return'),
    },
    async ({ workspaceId, query, limit }) => {
      try {
        const results = await client.searchWorkspace(workspaceId, query, limit);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(results, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error: ${error?.message || String(error)}`,
            },
          ],
          isError: true,
        };
      }
    },
  );
}
