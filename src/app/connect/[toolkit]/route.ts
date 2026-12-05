import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Legacy deep links must not trust a userId query parameter to start OAuth. */
export async function GET(req: NextRequest) {
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL;
  const origin = configuredOrigin ? new URL(configuredOrigin).origin : req.nextUrl.origin;
  const url = new URL("/connections", origin);
  url.searchParams.set("error", "Please start the app connection from your signed-in Connections page.");
  return NextResponse.redirect(url);
}
