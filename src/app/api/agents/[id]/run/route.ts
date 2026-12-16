import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { getAgentForUser } from "@/lib/serverAgents";
import {
  ensureFreeSubscription,
  getBillingSnapshot,
  getUserSubscription,
  incrementRunCount,
} from "@/lib/billing";
import { LIMIT_MESSAGES } from "@/lib/plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Server run endpoint — authorizes a work run against plan limits, then
 * lets the client workflow engine execute live connector steps.
 * Never fakes success.
 */
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const agent = await getAgentForUser(id, auth.userId);
  if (!agent) {
    return NextResponse.json(
      { ok: false, message: "Employee not found." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (agent.status === "paused" || agent.status === "archived") {
    return NextResponse.json(
      { ok: false, message: "This employee is paused or archived." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Monthly work-run quota (Free 100 / Pro 1000)
  await ensureFreeSubscription(auth.userId);
  const snap = await getBillingSnapshot(auth.userId);
  if (snap.runsUsedThisPeriod >= snap.limits.maxRunsPerMonth) {
    return NextResponse.json(
      {
        ok: false,
        limitReached: true,
        message: LIMIT_MESSAGES.runs,
        runsUsedThisPeriod: snap.runsUsedThisPeriod,
        maxRunsPerMonth: snap.limits.maxRunsPerMonth,
      },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sub = await getUserSubscription(auth.userId);
  let runsUsed = snap.runsUsedThisPeriod;
  try {
    const next = await incrementRunCount(
      auth.userId,
      sub?.current_period_start,
      snap.limits.maxRunsPerMonth
    );
    if (next == null) {
      return NextResponse.json(
        {
          ok: false,
          limitReached: true,
          message: LIMIT_MESSAGES.runs,
          runsUsedThisPeriod: snap.runsUsedThisPeriod,
          maxRunsPerMonth: snap.limits.maxRunsPerMonth,
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
    runsUsed = next;
  } catch (e) {
    // If the RPC is missing (schema lag), still authorize the run so work is not blocked.
    console.error("[agents/run] incrementRunCount", e);
  }

  return NextResponse.json(
    {
      ok: true,
      agentId: id,
      runsUsedThisPeriod: runsUsed,
      maxRunsPerMonth: snap.limits.maxRunsPerMonth,
      message: "Run authorized. Execute steps with live connectors on the client.",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
