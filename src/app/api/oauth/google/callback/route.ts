import { NextRequest, NextResponse } from "next/server";
import { saveConnection, verifyOAuthState } from "@/lib/connectors/tokenStore";
import { oauthAppOrigin } from "@/lib/oauthOrigin";

export async function GET(req: NextRequest) {
  const origin = oauthAppOrigin(req);
  const state = req.nextUrl.searchParams.get("state");
  const code = req.nextUrl.searchParams.get("code");
  const error = req.nextUrl.searchParams.get("error");
  const stateValue = verifyOAuthState(state);
  if (!stateValue) return NextResponse.redirect(`${origin}/connections?oauth=error&message=session`);
  const [userId, providerRaw] = stateValue.split("|");
  const provider = ["gmail", "gdrive", "gcal"].includes(providerRaw) ? providerRaw : "";
  if (!userId || !provider) return NextResponse.redirect(`${origin}/connections?oauth=error&message=session`);
  if (error) return NextResponse.redirect(`${origin}/connections?oauth=error&provider=${provider}`);
  if (!code) return NextResponse.redirect(`${origin}/connections?oauth=error&provider=${provider}`);

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return NextResponse.redirect(`${origin}/connections?oauth=error&provider=${provider}`);
  try {
    const redirectUri = `${origin}/api/oauth/google/callback`;
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
      signal: AbortSignal.timeout(15000),
    });
    const tokens = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokens.access_token) return NextResponse.redirect(`${origin}/connections?oauth=error&provider=${provider}`);
    const saved = await saveConnection({
      userId, connectorId: "google", accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || undefined,
      workspaceName: provider === "gmail" ? "Google Mail" : provider === "gdrive" ? "Google Drive" : "Google Calendar",
      scopes: typeof tokens.scope === "string" ? tokens.scope.split(/\\s+/).filter(Boolean) : undefined,
      connectedAt: new Date().toISOString(), lastVerifiedAt: new Date().toISOString(),
    });
    if (!saved.ok) return NextResponse.redirect(`${origin}/connections?oauth=error&provider=${provider}&message=save`);
    return NextResponse.redirect(`${origin}/connections?oauth=success&provider=${provider}`);
  } catch {
    return NextResponse.redirect(`${origin}/connections?oauth=error&provider=${provider}`);
  }
}
