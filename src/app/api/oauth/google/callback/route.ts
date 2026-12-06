import { NextRequest, NextResponse } from "next/server";

/** Reject callbacks from the retired, unsigned Google OAuth flow. */
export async function GET(req: NextRequest) {
  return NextResponse.redirect(new URL("/connections?error=google_unavailable", req.url));
}
