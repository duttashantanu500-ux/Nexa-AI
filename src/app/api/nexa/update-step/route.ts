import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
import { updateUserTaskStep } from "@/lib/nexa/taskStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    const parsed = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "A valid step update is required." }, { status: 400 });
    }
    const body = parsed as Record<string, unknown>;
    const mismatch = assertUserIdMatch(auth.userId, body.userId);
    if (mismatch) return mismatch;
    const taskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
    const stepIndex = body.stepIndex;
    if (!taskId || taskId.length > 200 || !Number.isInteger(stepIndex) || (stepIndex as number) < 0 || body.status !== "skipped") {
      return NextResponse.json({ ok: false, error: "Invalid step update." }, { status: 400 });
    }
    const ok = await updateUserTaskStep({
      userId: auth.userId, taskId, stepIndex: stepIndex as number, status: "skipped",
      error: String(body.error || "Skipped after an earlier failure."),
    });
    return NextResponse.json({ ok }, { status: ok ? 200 : 409 });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not update task step." }, { status: 500 });
  }
}
