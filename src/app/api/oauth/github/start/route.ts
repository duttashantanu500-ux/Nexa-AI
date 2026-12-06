import { NextResponse } from "next/server";

/** GitHub linking is unavailable until the full state-bound encrypted flow ships. */
export async function GET() {
  return NextResponse.json(
    { ok: false, message: "GitHub connections are not available yet. Please check back soon." },
    { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
