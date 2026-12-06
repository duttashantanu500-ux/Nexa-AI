import { NextRequest, NextResponse } from "next/server";

/** Reject callbacks from the retired, state-unbound GitHub OAuth flow. */
export async function GET(req: NextRequest) {
  return NextResponse.redirect(new URL("/connections?error=github_unavailable", req.url));
}
