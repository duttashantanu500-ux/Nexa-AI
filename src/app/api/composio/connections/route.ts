import { NextRequest, NextResponse } from "next/server";
import {
  countActiveConnections,
  listUserAccounts,
} from "@/lib/composio/accounts";
import { composioConfigured, composioUserId } from "@/lib/composio/client";
import {
  MAX_FREE_CONNECTIONS,
  effectivePlanId,
  getPlan,
} from "@/lib/plans";
import { getUserSubscription } from "@/lib/billing";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function resolveLimit(userId: string): Promise<number> {
  try {
    const sub = await getUserSubscription(userId);
    return getPlan(effectivePlanId(sub?.status)).limits.maxConnections;
  } catch {
    return MAX_FREE_CONNECTIONS;
  }
}

/** GET /api/composio/connections — session user only (never trust query userId). */
export async function GET(req: NextRequest) {
  if (!composioConfigured()) {
    return NextResponse.json({
      ok: false,
      configured: false,
      accounts: [],
      used: 0,
      limit: MAX_FREE_CONNECTIONS,
      error: "App connections aren’t available right now.",
    });
  }

  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  const userId = composioUserId(auth.userId);

  try {
    const [accounts, used, limit] = await Promise.all([
      listUserAccounts(userId),
      countActiveConnections(userId),
      resolveLimit(auth.userId),
    ]);
    const finite = Number.isFinite(limit);
    return NextResponse.json({
      ok: true,
      configured: true,
      accounts,
      used,
      limit: finite ? limit : null,
      unlimited: !finite,
      remaining: finite ? Math.max(0, limit - used) : null,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        accounts: [],
        error: "Could not load connections. Try again.",
      },
      { status: 500 }
    );
  }
}
