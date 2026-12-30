import { NextRequest, NextResponse } from "next/server";
import { loadLiveAccountOptions } from "@/lib/agentBuilder/liveAccountOptions";
import { requireAuthUser } from "@/lib/apiAuth";
import { readBoundedJsonObject } from "@/lib/readBoundedJson";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET/POST — return real Notion pages, Slack/Buffer channels, HubSpot samples
 * for the signed-in user so Hiring Desk / employee chat can show pickers.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const userId = auth.userId;
  if (!userId) {
    return NextResponse.json(
      { ok: false, message: "Sign in required.", options: null },
      { status: 401 }
    );
  }
  try {
    const options = await loadLiveAccountOptions(userId);
    return NextResponse.json({ ok: true, options });
  } catch (e) {
    console.error("[live-options]", e);
    return NextResponse.json(
      {
        ok: false,
        message: e instanceof Error ? e.message : "Failed to load account options",
        options: null,
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const parsed = await readBoundedJsonObject(req, 4 * 1024);
  if (!parsed.ok) return NextResponse.json({ ok: false, message: parsed.message, options: null }, { status: parsed.status });
  const userId = auth.userId;
  if (!userId) {
    return NextResponse.json(
      { ok: false, message: "Sign in required.", options: null },
      { status: 401 }
    );
  }
  try {
    const options = await loadLiveAccountOptions(userId);
    return NextResponse.json({ ok: true, options });
  } catch (e) {
    console.error("[live-options]", e);
    return NextResponse.json(
      {
        ok: false,
        message: e instanceof Error ? e.message : "Failed to load account options",
        options: null,
      },
      { status: 500 }
    );
  }
}
