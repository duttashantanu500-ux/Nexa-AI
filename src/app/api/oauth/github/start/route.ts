import { NextRequest, NextResponse } from "next/server";
import { signOAuthState } from "@/lib/connectors/tokenStore";
import { requireAuthUser } from "@/lib/apiAuth";

export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) {
    return NextResponse.json(
      {
        error:
          "GitHub is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.",
      },
      { status: 503 }
    );
  }
  const origin = process.env.NEXT_PUBLIC_APP_URL
    || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");
  const redirect = `${origin.replace(/\/$/, "")}/api/oauth/github/callback`;
  const state = signOAuthState(auth.userId);
  const url = `https://github.com/login/oauth/authorize?state=${encodeURIComponent(state)}&client_id=${encodeURIComponent(
    clientId
  )}&scope=${encodeURIComponent("repo read:user")}&redirect_uri=${encodeURIComponent(redirect)}`;
  return NextResponse.json({ ok: true, url });
}
