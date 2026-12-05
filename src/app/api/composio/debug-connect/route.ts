import { NextResponse } from "next/server";

/** Disabled: this legacy diagnostic performed real provider writes and used a shared debug identity. */
export async function GET() {
  return NextResponse.json(
    { ok: false, error: "This diagnostic is no longer available." },
    { status: 404 }
  );
}
