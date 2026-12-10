import { NextRequest, NextResponse } from "next/server";
import {
  discoverAppsForIntent,
  resolveToolkitFromText,
} from "@/lib/nexa/capabilityDiscovery";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import { composioUserId } from "@/lib/composio/client";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST /api/nexa/resolve-app
 * Resolve user text to apps from the full catalogue (not a fixed shortlist).
 * Body: { message, userId?, connectedSlugs? }
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const text = String(body.message || body.text || body.q || "").trim();
    if (!text) {
      return NextResponse.json(
        { ok: false, error: "Message required.", apps: [] },
        { status: 400 }
      );
    }

    const userId = composioUserId(auth.userId);
    if (text.length > 4000) {
      return NextResponse.json(
        { ok: false, error: "Please shorten your request.", apps: [] },
        { status: 413 }
      );
    }

    // Never trust browser-supplied connectedSlugs: it is display/input data,
    // not proof that this user has authorized an integration.
    let connectedSlugs: string[] = [];
    if (userId) {
      try {
        const accounts = await listUserAccounts(userId);
        connectedSlugs = accounts
          .filter((a) => isFullyConnected(a.status, a.isDisabled))
          .map((a) => a.toolkit);
      } catch {
        return NextResponse.json(
          { ok: false, error: "Could not verify your connected apps.", apps: [] },
          { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
        );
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
