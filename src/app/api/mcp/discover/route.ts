import { NextRequest, NextResponse } from "next/server";
import { discoverMcpTools } from "@/lib/mcp/client";
import { requireAuthUser, isSafeOutboundUrl } from "@/lib/apiAuth";

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const body = await req.json();
    const endpoint = String(body.endpoint || "").trim();
    if (!endpoint) {
      return NextResponse.json({ ok: false, error: "endpoint required" }, { status: 400 });
    }

    const safe = isSafeOutboundUrl(endpoint);
    if (!safe.ok) return NextResponse.json({ ok: false, error: safe.message }, { status: 400 });

    // Never accept long-lived secrets in body for storage — optional one-shot auth header only
    const authHeader =
      typeof body.authorization === "string" && body.authorization.length < 500
        ? body.authorization
        : undefined;

    const result = await discoverMcpTools(safe.url, authHeader);

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: "Could not reach this connection. Check the address and access key.",
        },
        { status: 200 }
      );
    }

    return NextResponse.json({
      ok: true,
      tools: result.tools || [],
      serverInfo: result.serverInfo,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: "Could not check this connection. Please try again." },
      { status: 500 }
    );
  }
}
