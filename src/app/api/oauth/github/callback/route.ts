import { NextRequest, NextResponse } from "next/server";
import { saveConnection, verifyOAuthState } from "@/lib/connectors/tokenStore";
import { oauthAppOrigin } from "@/lib/oauthOrigin";

export async function GET(req: NextRequest) {
  const origin = oauthAppOrigin(req);
  const state = req.nextUrl.searchParams.get("state");
  const code = req.nextUrl.searchParams.get("code");
  const error = req.nextUrl.searchParams.get("error");
  const userId = verifyOAuthState(state);
  if (!userId) return NextResponse.redirect(`${origin}/connections?error=github_session`);
  if (error || !code) return NextResponse.redirect(`${origin}/connections?error=github_oauth`);
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  if (!clientId || !clientSecret) return NextResponse.redirect(`${origin}/connections?error=github_setup`);
  try {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
      signal: AbortSignal.timeout(15000),
    });
    const token = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !token.access_token) return NextResponse.redirect(`${origin}/connections?error=github_token`);
    const profileRes = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/vnd.github+json", "User-Agent": "Nexa" },
      signal: AbortSignal.timeout(10000),
    });
    const profile = await profileRes.json().catch(() => ({}));
    if (!profileRes.ok) return NextResponse.redirect(`${origin}/connections?error=github_profile`);
    const saved = await saveConnection({
      userId, connectorId: "github", accessToken: token.access_token,
      workspaceName: profile.login || "GitHub",
      scopes: typeof token.scope === "string" ? token.scope.split(",").filter(Boolean) : undefined,
      connectedAt: new Date().toISOString(), lastVerifiedAt: new Date().toISOString(),
    });
    if (!saved.ok) return NextResponse.redirect(`${origin}/connections?error=github_save`);
    return NextResponse.redirect(`${origin}/connections?connected=github`);
  } catch {
    return NextResponse.redirect(`${origin}/connections?error=github_network`);
  }
}
