import { NextRequest, NextResponse } from "next/server";
import { composioApiKey, composioConfigured } from "@/lib/composio/client";
import { requireAuthUser } from "@/lib/apiAuth";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  if (!composioConfigured()) return NextResponse.json({ ok: false, configured: false, reachable: false, message: "Connected apps are temporarily unavailable." });
  try {
    const res = await fetch("https://backend.composio.dev/api/v3/toolkits?limit=1", {
      headers: { "x-api-key": composioApiKey(), Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    return NextResponse.json({
      ok: res.ok, configured: true, reachable: res.ok,
      message: res.ok ? "Connected apps are ready." : "Connected apps are temporarily unavailable.",
    }, { status: res.ok ? 200 : 503 });
  } catch {
    return NextResponse.json({ ok: false, configured: true, reachable: false, message: "Connected apps are temporarily unavailable." }, { status: 503 });
  }
}
