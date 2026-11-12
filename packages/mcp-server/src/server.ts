import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SyncNoteClient } from './client.js';
import { registerSyncNoteTools } from './tools.js';
import type { CreateMcpServerOptions } from './types.js';

/**
 * Factory to create and configure a SyncNote MCP server with all tools registered.
 */
export function createSyncNoteMcpServer(options: CreateMcpServerOptions = {}): McpServer {
  const client: SyncNoteClient =
    options.client ?? new SyncNoteClient(options.clientConfig);

  const server = new McpServer({
    name: options.serverInfo?.name ?? 'syncnote-mcp-server',
    version: options.serverInfo?.version ?? '1.0.0',
  });

  registerSyncNoteTools(server, client);

  return server;
}
