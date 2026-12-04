import { NextRequest, NextResponse } from "next/server";
import {
  buildExecutionPlan,
  formatPlanForChat,
} from "@/lib/nexa/executionPlan";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import { composioUserId } from "@/lib/composio/client";
import { createTaskFromPlan } from "@/lib/nexa/taskStore";
import { adminDb } from "@/lib/billing";
import { normalizePlannedAction } from "@/lib/nexa/actionSafety";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

/** POST /api/nexa/plan — build a real multi-step plan (no fake execution). */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    const parsed = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "A valid planning request is required." }, { status: 400 });
    }
    const body = parsed as Record<string, unknown>;
    const mismatch = assertUserIdMatch(auth.userId, typeof body.userId === "string" ? body.userId : null);
    if (mismatch) return mismatch;
    const text = String(body.message || body.text || "").trim();
    if (text.length > 12000) {
      return NextResponse.json({ ok: false, error: "The planning request is too long." }, { status: 413 });
    }
    const userId = composioUserId(auth.userId);
    const agentId = typeof body.agentId === "string" ? body.agentId.trim() : "";
    if (agentId) {
      const sb = adminDb();
      if (!sb) {
        return NextResponse.json({ ok: false, error: "Employee chat is temporarily unavailable." }, { status: 503 });
      }
      const { data: ownedAgent, error: agentError } = await sb
        .from("nexa_agents")
        .select("id")
        .eq("id", agentId)
        .eq("owner_user_id", auth.userId)
        .maybeSingle();
      if (agentError || !ownedAgent) {
        return NextResponse.json({ ok: false, error: "This employee is unavailable. Refresh and try again." }, { status: 404 });
      }
    }

    if (!text) {
      return NextResponse.json(
        { ok: false, error: "Message required." },
        { status: 400 }
      );
    }

    let connectedSlugs: string[] = [];
    try {
      const accounts = await listUserAccounts(userId);
      connectedSlugs = accounts
        .filter((a) => isFullyConnected(a.status, a.isDisabled))
        .map((a) => a.toolkit);
    } catch {
      return NextResponse.json(
        { ok: false, error: "Could not verify your connected apps. Please retry." },
        { status: 503 }
      );
    }

    const rawPlan = await buildExecutionPlan({ text, connectedSlugs });
    const plan = {
      ...rawPlan,
      steps: rawPlan.steps.map((step) => normalizePlannedAction(step)),
    };

    let taskId: string | null = null;
    if (userId && plan.steps.length) {
      const created = await createTaskFromPlan({
        userId,
        plan,
        source: agentId ? "employee" : "chat",
        employeeId: agentId || undefined,
      });
      taskId = created.taskId;
      if (!taskId) {
        return NextResponse.json({ ok: false, error: "Could not save this task. Please try again." }, { status: 503 });
      }
    }

    return NextResponse.json({
      ok: true,
      plan,
      taskId,
      message: formatPlanForChat(plan),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not build a plan." },
      { status: 500 }
    );
  }
}
