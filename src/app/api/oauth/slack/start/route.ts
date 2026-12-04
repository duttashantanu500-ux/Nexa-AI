import { NextRequest, NextResponse } from "next/server";
import { signOAuthState } from "@/lib/connectors/tokenStore";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

function appOrigin(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.replace(/\/$/, "")}`;
  }
  return "https://www.nexaiintelligence.online";
}

export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const clientId = process.env.SLACK_CLIENT_ID?.trim();
    if (!clientId) {
      return NextResponse.json(
        { error: "Slack connection is temporarily unavailable. Please try again later." },
        { status: 503 }
      );
    }

    const mismatch = assertUserIdMatch(auth.userId, req.nextUrl.searchParams.get("userId"));
    if (mismatch) return mismatch;
    const userId = auth.userId;
    if (!userId) {
      return NextResponse.json(
        { error: "Please sign in and try Connect again." },
        { status: 400 }
      );
    }

    try {
      const { assertCanAddConnection } = await import("@/lib/serverPlanGate");
      const gate = await assertCanAddConnection(userId, "slack");
      if (!gate.ok) {
        return NextResponse.json(
          { error: gate.message, limitReached: true },
          { status: 403 }
        );
      }
    } catch (gateErr) {
      console.error("[oauth/slack/start] plan gate", gateErr);
      // Do not block connect if billing check fails — prefer OAuth over hard 500
    }

    const redirect = `${appOrigin()}/api/oauth/slack/callback`;
    const state = signOAuthState(userId);
    const scopes = ["channels:read", "groups:read", "chat:write"].join(",");
    const url = `https://slack.com/oauth/v2/authorize?client_id=${encodeURIComponent(
      clientId
    )}&scope=${encodeURIComponent(scopes)}&redirect_uri=${encodeURIComponent(
      redirect
    )}&state=${encodeURIComponent(state)}`;

    return NextResponse.json({ ok: true, url });
  } catch (e) {
    console.error("[oauth/slack/start]", e);
    return NextResponse.json(
      {
        error: "Could not start Slack connection. Please try again.",
      },
      { status: 500 }
    );
  }
}
