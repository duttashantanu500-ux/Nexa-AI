import { NextRequest, NextResponse } from "next/server";

/** Google linking is unavailable until signed state and encrypted account storage ship. */
export async function GET(req: NextRequest) {
  return NextResponse.json(
    { ok: false, message: "Google connections are not available yet. Please check back soon." },
    { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
