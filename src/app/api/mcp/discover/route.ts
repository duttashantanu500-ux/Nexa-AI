import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";

/** Discovery is disabled until DNS-pinned, private-network-blocking egress is available. */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  return NextResponse.json(
    {
      ok: false,
      message: "Custom server discovery is temporarily unavailable while we improve connection security.",
    },
    { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
