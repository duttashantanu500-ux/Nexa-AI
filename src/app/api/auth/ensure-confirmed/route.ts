import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Email ownership must be established through Supabase's signed verification
 * link. A password alone is not proof of control of an email inbox, so this
 * endpoint must never use the service role to mark an address as confirmed.
 */
export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      needsEmailConfirmation: true,
      error: "Please verify your email using the link sent to your inbox.",
    },
    {
      status: 410,
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}
