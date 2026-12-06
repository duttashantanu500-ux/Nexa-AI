import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";

/**
 * Custom MCP discovery is temporarily unavailable until outbound requests
 * can be routed through a DNS-pinned, private-network-blocking egress layer.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  return NextResponse.json(
    {
      ok: false,
      message: "Custom server connections are temporarily unavailable while we improve connection security.",
    },
    { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
