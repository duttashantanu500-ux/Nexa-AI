import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { buildPlan } from "@/lib/agentEngine";
import type { BusinessContext } from "@/types";
import { readBoundedJsonObject } from "@/lib/readBoundedJson";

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
    const businessContext = body.businessContext && typeof body.businessContext === "object" && !Array.isArray(body.businessContext) ? body.businessContext as BusinessContext : null;
    const plan = buildPlan(goal, businessContext);
    return NextResponse.json({ plan });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Plan failed" },
      { status: 500 }
    );
  }
}
