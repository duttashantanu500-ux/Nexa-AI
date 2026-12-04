import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Legacy entry point. Connection creation now happens from the authenticated
 * Connections page so the browser can send its verified Supabase session.
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ toolkit: string }> }
) {
  const { toolkit: raw } = await ctx.params;
  const toolkit = String(raw || "").trim().toLowerCase();
  const params = new URLSearchParams();
  if (toolkit) params.set("app", toolkit);
  params.set(
    "notice",
    "Please start the connection from the signed-in Connections page."
  );
  return NextResponse.redirect(
    new URL(`/connections?${params.toString()}`, req.nextUrl.origin)
  );
}
