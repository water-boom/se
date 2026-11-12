import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createSyncNoteMcpServer } from './server.js';
import type { CreateMcpServerOptions } from './types.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

export * from './types.js';
export * from './client.js';
export * from './tools.js';
export * from './server.js';

/**
 * Start the SyncNote MCP server using stdio transport.
 */
export async function startStdioServer(options: CreateMcpServerOptions = {}): Promise<McpServer> {
  const server = createSyncNoteMcpServer(options);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

// Auto-run if executed directly via CLI
if (
  typeof process !== 'undefined' &&
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1]
) {
  startStdioServer().catch((error) => {
    console.error('Failed to start SyncNote MCP server on stdio:', error);
    process.exit(1);
  });
}
