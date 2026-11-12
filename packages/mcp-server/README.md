# @syncnote/mcp-server

Standard Model Context Protocol (MCP) server for SyncNote.

Exposes core SyncNote knowledge base and collaborative document management capabilities to external AI agents (such as Claude Desktop, Cursor, Antigravity, and MCP clients).

---

## 🛠️ Features & Tools

The server implements standard MCP tools using `@modelcontextprotocol/sdk`:

1. **`list_workspaces`**
   - Retrieve all accessible workspaces for the authenticated user.
   - No required parameters.

2. **`get_page_tree`**
   - Retrieve the document hierarchy and page tree structure for a specific workspace.
   - Parameters:
     - `workspaceId` (string, required): The UUID of the workspace.

3. **`read_document`**
   - Read full document content (Markdown and AST) along with metadata.
   - Parameters:
     - `documentId` (string, required): The UUID of the document.

4. **`acquire_lease_lock`**
   - Acquire a 60-second distributed Redis lease lock on a document for exclusive editing.
   - Parameters:
     - `documentId` (string, required): The UUID of the document to lock.

5. **`release_lease_lock`**
   - Release an acquired document distributed lease lock.
   - Parameters:
     - `documentId` (string, required): The UUID of the document to unlock.

6. **`search_workspace`**
   - Full-text search across workspace documents with ACL permission filtering.
   - Parameters:
     - `workspaceId` (string, required): The UUID of the workspace.
     - `query` (string, required): Search query keyword or phrase.
     - `limit` (number, optional): Maximum number of search results.

---

## 🚀 Getting Started

### Environment Variables

| Variable | Description | Default |
| :--- | :--- | :--- |
| `SYNCNOTE_API_URL` | SyncNote backend REST API base URL | `http://localhost:3000` |
| `SYNCNOTE_TOKEN` | Bearer JWT token for authentication | `""` |

### Running via Stdio

To connect with Claude Desktop or any MCP host:

```json
{
  "mcpServers": {
    "syncnote": {
      "command": "node",
      "args": ["packages/mcp-server/dist/index.js"],
      "env": {
        "SYNCNOTE_API_URL": "http://localhost:3000",
        "SYNCNOTE_TOKEN": "<YOUR_BEARER_JWT_TOKEN>"
      }
    }
  }
}
```

### Programmatic Usage

```typescript
import { createSyncNoteMcpServer, SyncNoteClient } from '@syncnote/mcp-server';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const client = new SyncNoteClient({
  baseUrl: 'http://localhost:3000',
  token: 'my-jwt-token',
});

const server = createSyncNoteMcpServer({ client });
const transport = new StdioServerTransport();
await server.connect(transport);
```
