/**
 * Custom tools connection storage + execute helpers.
 */
import {
  loadConnection, saveConnection, deleteConnection, type StoredConnection,
} from "./tokenStore";
import { discoverMcpTools, callMcpTool } from "../mcp/client";

export type McpToolInfo = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export async function resolveMcpConnection(userId: string): Promise<{ endpoint: string; authHeader?: string; meta: StoredConnection } | null> {
  const conn = await loadConnection(userId, "mcp");
  if (!conn?.accessToken) return null;
  return { endpoint: conn.accessToken, authHeader: conn.refreshToken, meta: conn };
}

export async function getMcpConnection(userId: string): Promise<StoredConnection | null> {
  return loadConnection(userId, "mcp");
}

export async function testMcpConnection(params: { userId?: string; endpoint?: string; authHeader?: string }): Promise<{ ok: boolean; message: string; tools?: McpToolInfo[] }> {
  const conn = params.userId ? await loadConnection(params.userId, "mcp") : null;
  const endpoint = params.endpoint || conn?.accessToken || "";
  const authHeader = params.authHeader || conn?.refreshToken;
  if (!endpoint) return { ok: false, message: "Connect your custom tools first." };
  const result = await discoverMcpTools(endpoint, authHeader);
  if (!result.ok) return { ok: false, message: "Could not reach this connection. Check the address and access key." };
  if (conn) {
    const saved = await saveConnection({ ...conn, discoveredTools: (result.tools || []).slice(0, 200), lastVerifiedAt: new Date().toISOString() });
    if (!saved.ok) return { ok: false, message: "Could not refresh the tool list. Try again." };
  }
  return { ok: true, message: "Connection is working.", tools: result.tools || [] };
}

export async function saveMcpConnection(params: { userId: string; endpoint: string; authHeader?: string; workspaceName?: string; discoveredTools?: McpToolInfo[] }): Promise<{ ok: boolean; message?: string }> {
  try {
    const result = await saveConnection({
      userId: params.userId, connectorId: "mcp", accessToken: params.endpoint,
      refreshToken: params.authHeader, workspaceName: params.workspaceName || "Custom tools",
      discoveredTools: (params.discoveredTools || []).slice(0, 200),
      connectedAt: new Date().toISOString(), lastVerifiedAt: new Date().toISOString(),
    });
    return result.ok ? { ok: true } : { ok: false, message: "Could not save your connection." };
  } catch {
    return { ok: false, message: "Could not save your connection." };
  }
}

export async function removeMcpConnection(userId: string): Promise<void> {
  await deleteConnection(userId, "mcp");
}

export function parseApprovedTools(conn: StoredConnection | null): string[] {
  return (conn?.scopes || []).filter(Boolean);
}

export async function setApprovedTools(userId: string, tools: string[]): Promise<{ ok: boolean; message?: string }> {
  const conn = await loadConnection(userId, "mcp");
  if (!conn) return { ok: false, message: "Connect custom tools first." };
  const available = new Set((conn.discoveredTools || []).map((tool) => tool.name));
  if (tools.some((tool) => !available.has(tool))) return { ok: false, message: "Choose tools from the list provided by your server." };
  try {
    const result = await saveConnection({ ...conn, scopes: tools, lastVerifiedAt: new Date().toISOString() });
    return result.ok ? { ok: true } : { ok: false, message: "Could not save tool approvals." };
  } catch {
    return { ok: false, message: "Could not save tool approvals." };
  }
}

export async function approveMcpTools(userId: string, tools: string[]) {
  return setApprovedTools(userId, tools);
}

export async function executeApprovedMcpTool(params: { userId: string; toolName: string; args?: Record<string, unknown> }): Promise<{ ok: boolean; message: string; data?: unknown }> {
  const resolved = await resolveMcpConnection(params.userId);
  if (!resolved) return { ok: false, message: "Connect custom tools first." };
  if (!parseApprovedTools(resolved.meta).includes(params.toolName) || !(resolved.meta.discoveredTools || []).some((tool) => tool.name === params.toolName)) {
    return { ok: false, message: "This tool has not been approved." };
  }
  const result = await callMcpTool(resolved.endpoint, params.toolName, params.args || {}, resolved.authHeader);
  if (!result.ok) return { ok: false, message: result.error || "The tool could not be run." };
  return { ok: true, message: "Done", data: result.result };
}
