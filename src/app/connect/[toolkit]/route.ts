import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Legacy deep links must not trust a userId query parameter to start OAuth. */
export async function GET(req: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\\/$/, "") || req.nextUrl.origin;
  const url = new URL("/connections?error=" + encodeURIComponent("Please start the app connection from your signed-in Connections page."), origin);
  return NextResponse.redirect(url);
}
