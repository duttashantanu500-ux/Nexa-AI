import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { listUserAccounts } from "@/lib/composio/accounts";
import {
  composioConfigured,
  composioFetch,
  composioUserId,
} from "@/lib/composio/client";
import { readBoundedJsonObject } from "@/lib/readBoundedJson";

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
    const parsed = await readBoundedJsonObject(req, 4 * 1024);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.message }, { status: parsed.status });
    const body = parsed.body;
    const userId = composioUserId(auth.userId);
    const connectedAccountId = (typeof body.connectedAccountId === "string" ? body.connectedAccountId
      : typeof body.id === "string" ? body.id : "").trim().slice(0, 128);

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
