import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";

/** Arbitrary outbound fetch is disabled until DNS-pinned, private-network-safe egress is available. */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(
    { ok: false, error: "Website analysis is temporarily unavailable while we improve connection security.", summary: null },
    { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
