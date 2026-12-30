import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { buildPlan, executeResearchMission } from "@/lib/agentEngine";
import type { BusinessContext } from "@/types";
import { readBoundedJsonObject } from "@/lib/readBoundedJson";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const parsed = await readBoundedJsonObject(req, 16 * 1024);
    if (!parsed.ok) return NextResponse.json({ error: parsed.message }, { status: parsed.status });
    const body = parsed.body;
    const goal = typeof body.goal === "string" ? body.goal.trim() : "";
    if (!goal || goal.length > 2_000) {
      return NextResponse.json({ error: "Goal required" }, { status: 400 });
    }

    // Always rebuild plan from goal so requirements stay mission-specific
    const businessContext = body.businessContext && typeof body.businessContext === "object" && !Array.isArray(body.businessContext) ? body.businessContext as BusinessContext : null;
    const plan = buildPlan(goal, businessContext);
    const requestedPages = Number(body.maxPages);
    const maxPages = Number.isFinite(requestedPages) ? Math.max(1, Math.min(10, Math.trunc(requestedPages))) : 8;

    const result = await executeResearchMission({
      goal,
      business: businessContext,
      plan,
      maxPages,
    });

    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json(
      {
        ok: false,
        status: "failed",
        error: "Something went wrong. Please try again.",
        activity: [],
        progress: 0,
        steps: [],
      },
      { status: 500 }
    );
  }
}
