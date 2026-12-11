import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { listUserAccounts } from "@/lib/composio/accounts";
import {
  composioConfigured,
  composioFetch,
  composioUserId,
} from "@/lib/composio/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/composio/disconnect  body: { userId, connectedAccountId } */
export async function POST(req: NextRequest) {
  if (!composioConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "App connections aren’t available right now. Please try again later.",
      },
      { status: 503 }
    );
  }

  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const maxBodyBytes = 8 * 1024;
    if (Number(req.headers.get("content-length") || 0) > maxBodyBytes) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > maxBodyBytes) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    const userId = composioUserId(auth.userId);
    const connectedAccountId = String(
      body.connectedAccountId || body.id || ""
    ).trim();

    if (!userId) {
      return NextResponse.json(
        { ok: false, error: "Sign in required." },
        { status: 401 }
      );
    }
    if (!connectedAccountId) {
      return NextResponse.json(
        { ok: false, error: "Missing connection id." },
        { status: 400 }
      );
    }

    const accounts = await listUserAccounts(userId);
    const owned = accounts.find((a) => a.id === connectedAccountId);
    if (!owned) {
      return NextResponse.json(
        { ok: false, error: "Connection not found for this account." },
        { status: 404 }
      );
    }

    const deleted = await composioFetch(
      `/connected_accounts/${encodeURIComponent(connectedAccountId)}`,
      { method: "DELETE" }
    );

    if (!deleted.ok && deleted.status !== 404) {
      return NextResponse.json(
        { ok: false, error: "Could not disconnect. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not disconnect. Please try again." },
      { status: 500 }
    );
  }
}
