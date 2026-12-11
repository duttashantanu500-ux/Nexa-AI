import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { buildPlan, executeResearchMission } from "@/lib/agentEngine";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    if (Number(req.headers.get("content-length") || 0) > 16 * 1024) return NextResponse.json({ error: "Request is too large." }, { status: 413 });
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    const goal = String(body.goal || "").trim();
    if (!goal) {
      return NextResponse.json({ error: "Goal required" }, { status: 400 });
    }

    if (goal.length > 2000) {
      return NextResponse.json({ error: "Please shorten the mission goal." }, { status: 413 });
    }
    const businessContext = typeof body.businessContext === "string"
      ? body.businessContext.slice(0, 2000)
      : null;

    // Always rebuild plan from goal so requirements stay mission-specific
    const plan = buildPlan(goal, businessContext);

    const result = await executeResearchMission({
      goal,
      business: businessContext,
      plan,
      maxPages: Number.isFinite(Number(body.maxPages))
        ? Math.max(1, Math.min(Math.floor(Number(body.maxPages)), 10))
        : 8,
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
