/**
 * Custom MCP client is deliberately disabled until DNS-pinned, private-network-
 * blocking egress is deployed. Keep these typed stubs so callers fail closed.
 */

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpDiscoverResult {
  ok: boolean;
  tools?: McpTool[];
  error?: string;
  serverInfo?: { name?: string; version?: string };
}

export interface McpCallResult {
  ok: boolean;
  result?: unknown;
  error?: string;
}

const DISCOVERY_DISABLED =
  "Custom server checks are temporarily unavailable while we improve connection security.";
const EXECUTION_DISABLED =
  "Custom server execution is temporarily unavailable while we improve connection security.";

export async function discoverMcpTools(
  _endpoint: string,
  _authHeader?: string
): Promise<McpDiscoverResult> {
  return { ok: false, error: DISCOVERY_DISABLED };
}

export async function callMcpTool(
  _endpoint: string,
  _toolName: string,
  _args: Record<string, unknown>,
  _authHeader?: string
): Promise<McpCallResult> {
  return { ok: false, error: EXECUTION_DISABLED };
}
