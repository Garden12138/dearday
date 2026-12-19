import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createDearDayMcpServer } from "../src/lib/mcp-server";

async function main() {
  const server = createDearDayMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Log exclusively to stderr so stdout stays pure JSON-RPC for MCP stdio
  console.error("dearday-mcp server connected via stdio");
}

main().catch((err) => {
  console.error("dearday-mcp fatal error:", err);
  process.exit(1);
});
