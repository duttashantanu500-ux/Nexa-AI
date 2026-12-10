import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { buildPlan } from "@/lib/agentEngine";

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
    const plan = buildPlan(goal, businessContext);
    return NextResponse.json({ plan });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Plan failed" },
      { status: 500 }
    );
  }
}
