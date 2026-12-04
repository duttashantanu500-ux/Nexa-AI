import { NextRequest, NextResponse } from "next/server";
import {
  discoverAppsForIntent,
  resolveToolkitFromText,
} from "@/lib/nexa/capabilityDiscovery";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import { composioUserId } from "@/lib/composio/client";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST /api/nexa/resolve-app
 * Resolve user text to apps from the full catalogue (not a fixed shortlist).
 * Body: { message, userId?, connectedSlugs? }
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    const body = await req.json().catch(() => ({}));
    const mismatch = assertUserIdMatch(auth.userId, body.userId);
    if (mismatch) return mismatch;
    const text = String(body.message || body.text || body.q || "").trim();
    if (!text) {
      return NextResponse.json(
        { ok: false, error: "Message required.", apps: [] },
        { status: 400 }
      );
    }

    const userId = composioUserId(auth.userId);
    let connectedSlugs: string[] = Array.isArray(body.connectedSlugs)
      ? body.connectedSlugs.map(String)
      : [];

    if (userId && !connectedSlugs.length) {
      try {
        const accounts = await listUserAccounts(userId);
        connectedSlugs = accounts
          .filter((a) => isFullyConnected(a.status, a.isDisabled))
          .map((a) => a.toolkit);
      } catch {
        /* */
      }
    }

    const best = await resolveToolkitFromText(text, connectedSlugs);
    const apps = await discoverAppsForIntent(text, connectedSlugs);

    return NextResponse.json({
      ok: true,
      best,
      apps: apps.slice(0, 12),
      connectedSlugs,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not resolve app.", apps: [] },
      { status: 500 }
    );
  }
}
