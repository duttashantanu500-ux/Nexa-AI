import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { buildPlan, executeResearchMission } from "@/lib/agentEngine";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const body = await req.json();
    const goal = String(body.goal || "").trim();
    if (!goal) {
      return NextResponse.json({ error: "Goal required" }, { status: 400 });
    }

    // Always rebuild plan from goal so requirements stay mission-specific
    const plan = buildPlan(goal, body.businessContext || null);

    const result = await executeResearchMission({
      goal,
      business: body.businessContext || null,
      plan,
      maxPages: Math.min(Number(body.maxPages) || 8, 10),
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
