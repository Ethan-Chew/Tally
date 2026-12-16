import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildApp } from "./app.js";
import { pool } from "./db/client.js";
import { createMcpServer } from "./mcp/tools.js";

/**
 * Tally as an MCP server over stdio, for Claude Desktop, Claude Code and other MCP clients.
 * It needs only DATABASE_URL: the API runs in this process (no port is opened), and stdout carries
 * the MCP messages, so the app's logs go to stderr.
 */
const app = await buildApp({ logStream: process.stderr, logLevel: process.env.LOG_LEVEL ?? "warn", serveWeb: false });
await app.ready();

const server = createMcpServer(app, { readOnly: ["1", "true", "yes"].includes((process.env.TALLY_MCP_READ_ONLY ?? "").toLowerCase()) });
const transport = new StdioServerTransport();

let closing = false;
const close = async () => {
  if (closing) return;
  closing = true;
  await server.close().catch(() => {});
  await app.close();
  await pool.end();
  process.exit(0);
};
transport.onclose = close;
process.stdin.on("end", close); // the client went away
process.on("SIGINT", close);
process.on("SIGTERM", close);

await server.connect(transport);
