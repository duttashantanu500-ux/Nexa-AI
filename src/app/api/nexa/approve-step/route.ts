import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
import { approvePersistedPlanStep } from "@/lib/nexa/taskStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/nexa/approve-step
 * Persist consent for one exact, pending write step owned by the caller.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    const body = await req.json().catch(() => ({}));
    const mismatch = assertUserIdMatch(auth.userId, body.userId);
    if (mismatch) return mismatch;

    const taskId = String(body.taskId || "");
    const toolkit = String(body.toolkit || "").toLowerCase().trim();
    const toolSlug = String(body.toolSlug || "").trim();
    const stepIndex = Number(body.stepIndex);
    const args = body.arguments && typeof body.arguments === "object" && !Array.isArray(body.arguments)
      ? body.arguments as Record<string, unknown>
      : null;

    if (!taskId || !toolkit || !toolSlug || !Number.isInteger(stepIndex) || stepIndex < 0 || !args) {
      return NextResponse.json({ ok: false, error: "A complete saved action is required for approval." }, { status: 400 });
    }

    const approved = await approvePersistedPlanStep({
      userId: auth.userId,
      taskId,
      stepIndex,
      toolkit,
      toolSlug,
      args,
    });
    if (!approved) {
      return NextResponse.json({ ok: false, error: "This action is no longer pending, or its saved details do not match. Create a fresh plan." }, { status: 409 });
    }
    return NextResponse.json({ ok: true, status: "approved" });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not save approval." }, { status: 500 });
  }
}
