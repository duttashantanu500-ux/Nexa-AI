import { NextRequest, NextResponse } from "next/server";
import { getMcpConnection, parseApprovedTools } from "@/lib/connectors/mcpAuth";
import { requireAuthUser } from "@/lib/apiAuth";
export const runtime = "nodejs";
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const conn = await getMcpConnection(auth.userId);
    if (!conn) return NextResponse.json({ status: "available", message: "Connect your server to use its tools." });
    const approvedTools = parseApprovedTools(conn);
    return NextResponse.json({
      status: "connected",
      message: approvedTools.length ? `${approvedTools.length} approved tools` : "Connected. Choose which tools employees may use.",
      label: conn.workspaceName || "Custom tools",
      endpointHost: safeHost(conn.accessToken),
      approvedTools,
      discoveredTools: conn.discoveredTools || [],
    });
  } catch {
    return NextResponse.json({ status: "error", message: "Could not load this connection." }, { status: 500 });
  }
}
function safeHost(value: string): string {
  try { return new URL(value).host; } catch { return ""; }
}
