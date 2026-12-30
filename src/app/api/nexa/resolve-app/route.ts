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
    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(declaredLength) && declaredLength > 16 * 1024) {
      return NextResponse.json({ ok: false, error: "That request is too large.", apps: [] }, { status: 413 });
    }
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > 16 * 1024) {
      return NextResponse.json({ ok: false, error: "That request is too large.", apps: [] }, { status: 413 });
    }
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json({ ok: false, error: "Invalid request.", apps: [] }, { status: 400 });
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request.", apps: [] }, { status: 400 });
    }
    const text = typeof body.message === "string" ? body.message.trim()
      : typeof body.text === "string" ? body.text.trim()
      : typeof body.q === "string" ? body.q.trim() : "";
    if (text.length > 8_000) {
      return NextResponse.json({ ok: false, error: "That message is too long.", apps: [] }, { status: 413 });
    }
    if (!text) {
      return NextResponse.json(
        { ok: false, error: "Message required.", apps: [] },
        { status: 400 }
      );
    }

    const userId = composioUserId(auth.userId);
    // Connected-app context must come from the authenticated account, never
    // from client-supplied slugs that could misrepresent another user's access.
    let connectedSlugs: string[] = [];
    if (userId) {
      try {
        const accounts = await listUserAccounts(userId);
        connectedSlugs = accounts
          .filter((a) => isFullyConnected(a.status, a.isDisabled))
          .map((a) => a.toolkit);
      } catch {
        connectedSlugs = [];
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
