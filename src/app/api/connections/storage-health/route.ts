import { NextResponse } from "next/server";
import { checkTokenStorageHealth } from "@/lib/connectors/tokenStore";

/** Return a customer-safe availability signal without exposing infrastructure details. */
export async function GET() {
  const health = await checkTokenStorageHealth();
  if (health.ok && health.mode === "supabase") {
    return NextResponse.json({ ok: true, message: "Connection storage is ready." });
  }
  if (!health.ok) {
    console.error("[connection-storage-health]", health.reason, health.detail || "");
  }
  return NextResponse.json({
    ok: false,
    message: "App connections are temporarily unavailable. Please try again later.",
  });
}
