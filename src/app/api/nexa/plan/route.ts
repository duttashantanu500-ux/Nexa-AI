import { NextRequest, NextResponse } from "next/server";
import {
  buildExecutionPlan,
  formatPlanForChat,
} from "@/lib/nexa/executionPlan";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import { composioUserId } from "@/lib/composio/client";
import { createTaskFromPlan } from "@/lib/nexa/taskStore";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

/** POST /api/nexa/plan — build a real multi-step plan (no fake execution). */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  try {
    const body = await req.json().catch(() => ({}));
    const text = String(body.message || body.text || "").trim();
    const userId = composioUserId(auth.userId);

    if (!text) {
      return NextResponse.json(
        { ok: false, error: "Message required." },
        { status: 400 }
      );
    }

    let connectedSlugs: string[] = Array.isArray(body.connectedSlugs)
      ? body.connectedSlugs.map(String)
      : [];

    if (userId && !connectedSlugs.length) {
      try {
        const accounts = await listUserAccounts(userId);
        connectedSlugs = accounts
          .filter((a) => isFullyConnected(a.status, a.isDisabled))
          .map((a) => a.toolkit);
      } catch {
        /* */
      }
    }

    const plan = await buildExecutionPlan({ text, connectedSlugs });

    let taskId: string | null = null;
    if (userId && plan.steps.length) {
      const created = await createTaskFromPlan({
        userId,
        plan,
        source: "chat",
      });
      taskId = created.taskId;
      if (!taskId) {
        return NextResponse.json(
          { ok: false, error: "Could not save this plan. Please try again." },
          { status: 503 }
        );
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
