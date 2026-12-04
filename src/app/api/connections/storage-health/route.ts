import { NextResponse } from "next/server";
import { checkTokenStorageHealth, hasServiceRoleKey } from "@/lib/connectors/tokenStore";

/** Public-safe status only. Internal setup details stay out of the customer UI. */
export async function GET() {
  const health = await checkTokenStorageHealth();
  const ready = health.ok && health.mode === "supabase" && hasServiceRoleKey();
  return NextResponse.json({
    ok: ready,
    message: ready
      ? "Your connections are ready."
      : "Connected apps are temporarily unavailable. Please try again later.",
  }, { headers: { "Cache-Control": "no-store" } });
}
