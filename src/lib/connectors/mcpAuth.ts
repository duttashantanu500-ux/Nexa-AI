/**
 * Custom tools connection storage + execute helpers.
 */

import { discoverMcpTools } from "@/lib/mcp/client";
import {
  loadConnection,
  saveConnection,
  deleteConnection,
  type StoredConnection,
} from "./tokenStore";

export type McpToolInfo = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export async function resolveMcpConnection(
  userId: string
): Promise<{ endpoint: string; authHeader?: string; meta: StoredConnection } | null> {
  const conn = await loadConnection(userId, "mcp");
  if (!conn?.accessToken) return null;
  return {
    endpoint: conn.accessToken,
    authHeader: conn.refreshToken,
    meta: conn,
  };
}

/** Alias used by plan gates and status routes. */
export async function getMcpConnection(
  userId: string
): Promise<StoredConnection | null> {
  return loadConnection(userId, "mcp");
}

export async function testMcpConnection(params: {
  userId?: string;
  endpoint?: string;
  authHeader?: string;
}): Promise<{ ok: boolean; message: string; tools?: McpToolInfo[] }> {
  const saved = !params.endpoint && params.userId
    ? await loadConnection(params.userId, "mcp")
    : null;
  const endpoint = params.endpoint || saved?.accessToken || "";
  const authHeader = params.authHeader || saved?.refreshToken || undefined;
  if (!endpoint) {
    return { ok: false, message: "No custom tools endpoint configured." };
  }
  const result = await discoverMcpTools(endpoint, authHeader);
  if (!result.ok) return { ok: false, message: result.error || "Could not reach your custom tools server." };
  return { ok: true, message: "Custom tools server is reachable.", tools: result.tools || [] };
}

export async function saveMcpConnection(params: {
  userId: string;
  endpoint: string;
  authHeader?: string;
  workspaceName?: string;
  discoveredTools?: McpToolInfo[];
}): Promise<{ ok: boolean; message?: string }> {
  try {
    await saveConnection({
      userId: params.userId,
      connectorId: "mcp",
      accessToken: params.endpoint,
      refreshToken: params.authHeader,
      workspaceName: params.workspaceName || "Custom tools",
      providerAccountRef: JSON.stringify(params.discoveredTools || []),
      connectedAt: new Date().toISOString(),
      lastVerifiedAt: new Date().toISOString(),
    });
    return { ok: true };
  } catch {
    return { ok: false, message: "Could not save your custom tools connection." };
  }
}

export async function removeMcpConnection(userId: string): Promise<void> {
  await deleteConnection(userId, "mcp");
}

export function parseDiscoveredTools(conn: StoredConnection | null): McpToolInfo[] {
  try {
    const parsed = JSON.parse(conn?.providerAccountRef || "[]");
    return Array.isArray(parsed)
      ? parsed.filter((item): item is McpToolInfo => item && typeof item.name === "string")
      : [];
  } catch {
    return [];
  }
}

export function parseApprovedTools(conn: StoredConnection | null): string[] {
  const scopes = conn?.scopes || [];
  return scopes.filter(Boolean);
}

export async function setApprovedTools(
  userId: string,
  tools: string[]
): Promise<{ ok: boolean; message?: string }> {
  const conn = await loadConnection(userId, "mcp");
  if (!conn) return { ok: false, message: "Connect custom tools first." };
  try {
    await saveConnection({
      ...conn,
      scopes: tools,
      lastVerifiedAt: new Date().toISOString(),
    });
    return { ok: true };
  } catch {
    return { ok: false, message: "Could not save tool approvals." };
  }
}

export async function approveMcpTools(
  userId: string,
  tools: string[]
): Promise<{ ok: boolean; message?: string }> {
  return setApprovedTools(userId, tools);
}

export async function executeApprovedMcpTool(params: {
  userId: string;
  toolName: string;
  args?: Record<string, unknown>;
}): Promise<{ ok: boolean; message: string; data?: unknown }> {
  const resolved = await resolveMcpConnection(params.userId);
  if (!resolved) {
    return { ok: false, message: "Connect custom tools first." };
  }
  const approved = parseApprovedTools(resolved.meta);
  if (!approved.includes(params.toolName)) {
    return {
      ok: false,
      message: "This tool is not approved for your AI employees yet.",
    };
  }
  return {
    ok: false,
    message: "Run this tool from the browser while signed in.",
  };
}


export async function connectAndDiscover(params: { userId: string; endpoint: string; authorization?: string; label?: string }): Promise<{ ok: boolean; message?: string; tools?: McpToolInfo[] }> {
  const discovered = await discoverMcpTools(params.endpoint, params.authorization);
  if (!discovered.ok) return { ok: false, message: discovered.error || "Could not connect to this server." };
  const saved = await saveMcpConnection({ userId: params.userId, endpoint: params.endpoint, authHeader: params.authorization, workspaceName: params.label, discoveredTools: discovered.tools || [] });
  if (!saved.ok) return { ok: false, message: saved.message || "Could not save this connection." };
  return { ok: true, tools: discovered.tools || [] };
}

export async function deleteMcpConnection(userId: string): Promise<void> {
  return removeMcpConnection(userId);
}
