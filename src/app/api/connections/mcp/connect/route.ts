import { NextRequest, NextResponse } from "next/server";
import { getMcpConnection, saveMcpConnection } from "@/lib/connectors/mcpAuth";
import { discoverMcpTools } from "@/lib/mcp/client";
import { getBillingSnapshot, ensureFreeSubscription } from "@/lib/billing";
import { LIMIT_MESSAGES } from "@/lib/plans";
import { loadConnection } from "@/lib/connectors/tokenStore";
import { requireAuthUser, assertUserIdMatch, isSafeOutboundUrl } from "@/lib/apiAuth";

export const runtime = "nodejs";
const EXTERNAL = ["notion", "slack", "buffer", "hubspot", "ideogram", "mcp"] as const;

async function countConnected(userId: string): Promise<number> {
  let count = 0;
  for (const id of EXTERNAL) {
    const connection = id === "mcp" ? await getMcpConnection(userId) : await loadConnection(userId, id);
    if (connection) count++;
  }
  return count;
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const mismatch = assertUserIdMatch(auth.userId, typeof body.userId === "string" ? body.userId : undefined);
    if (mismatch) return mismatch;
    const endpointRaw = String(body.endpoint || "").trim();
    const authorization = typeof body.authorization === "string" ? body.authorization.slice(0, 2000) : undefined;
    const label = typeof body.label === "string" ? body.label.slice(0, 80) : undefined;
    if (!endpointRaw) return NextResponse.json({ ok: false, message: "Enter your server address." }, { status: 400 });
    const safeUrl = isSafeOutboundUrl(endpointRaw);
    if (!safeUrl.ok) return NextResponse.json({ ok: false, message: safeUrl.message }, { status: 400 });

    if (!(await getMcpConnection(auth.userId))) {
      await ensureFreeSubscription(auth.userId);
      const snapshot = await getBillingSnapshot(auth.userId);
      if (snapshot.limits.maxConnections !== Number.POSITIVE_INFINITY &&
          await countConnected(auth.userId) >= snapshot.limits.maxConnections) {
        return NextResponse.json({ ok: false, message: LIMIT_MESSAGES.connections, limitReached: true }, { status: 403 });
      }
    }

    const discovered = await discoverMcpTools(safeUrl.url, authorization);
    if (!discovered.ok) return NextResponse.json({ ok: false, message: "Could not connect. Check the address and access key, then try again." }, { status: 400 });
    const saved = await saveMcpConnection({ userId: auth.userId, endpoint: safeUrl.url, authHeader: authorization, workspaceName: label, discoveredTools: discovered.tools || [] });
    if (!saved.ok) return NextResponse.json({ ok: false, message: saved.message || "Could not save connection." }, { status: 503 });
    return NextResponse.json({ ok: true, message: "Connected.", tools: discovered.tools || [] });
  } catch {
    return NextResponse.json({ ok: false, message: "Could not connect. Check the address and try again." }, { status: 500 });
  }
}
