import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";

/** Do not make outbound calls to saved MCP endpoints until egress is hardened. */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  return NextResponse.json(
    {
      ok: false,
      message: "Custom server checks are temporarily unavailable while we improve connection security.",
    },
    { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
