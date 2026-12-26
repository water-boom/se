import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { SyncNoteClient } from './client.js';

const SAFE_RESOURCE_ID = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Resource ID may only contain letters, digits, hyphens, and underscores');

/**
 * Register core Noter tools to an MCP server instance.
 */
export function registerSyncNoteTools(server: McpServer, client: SyncNoteClient): void {
  /** 查询当前授权用户可访问的工作区列表。 */
  server.tool(
    'list_workspaces',
    'Retrieve accessible workspaces for the authenticated user in Noter',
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

  /** 获取指定工作区的文档层级树（含定稿锁状态元数据）。 */
  server.tool(
    'get_page_tree',
    'Get the document hierarchy / page tree structure (including freeze lock status isLocked) for a given workspace',
    {
      workspaceId: SAFE_RESOURCE_ID.describe('The UUID of the workspace'),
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

  /** 读取文档详情、富文本内容与定稿治理锁状态。 */
  server.tool(
    'read_document',
    'Get document content (Markdown and AST), tags, and freeze lock metadata (isLocked, lockedBy, lockedAt, lockReason) for a document',
    {
      documentId: SAFE_RESOURCE_ID.describe('The UUID of the document to read'),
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

  /** 在工作区范围内执行全文检索。 */
  server.tool(
    'search_workspace',
    'Search workspace documents by keyword query with full-text search and ACL filtering',
    {
      workspaceId: SAFE_RESOURCE_ID.describe('The UUID of the workspace to search'),
      query: z.string().min(1).max(500).describe('Search query keyword or phrase'),
      limit: z.number().int().min(1).max(100).optional().describe('Maximum number of search results to return (1-100)'),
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
