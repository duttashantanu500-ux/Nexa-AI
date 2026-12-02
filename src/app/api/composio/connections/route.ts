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
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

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

/** GET /api/composio/connections?userId= */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const claimedUserId = req.nextUrl.searchParams.get("userId");
  const mismatch = assertUserIdMatch(auth.userId, claimedUserId);
  if (mismatch) return mismatch;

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

  const userId = composioUserId(auth.userId);
  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Sign in required.", accounts: [] },
      { status: 401 }
    );
  }

  try {
    const [accounts, used, limit] = await Promise.all([
      listUserAccounts(userId),
      countActiveConnections(userId),
      resolveLimit(userId),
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
  } catch (e: any) {
    return NextResponse.json(
      {
        ok: false,
        accounts: [],
        error: e?.message || "Failed to list connections",
      },
      { status: 500 }
    );
  }
}
