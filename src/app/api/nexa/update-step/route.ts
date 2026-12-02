import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
import { updateUserTaskStep } from "@/lib/nexa/taskStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    const body = await req.json().catch(() => ({}));
    const mismatch = assertUserIdMatch(auth.userId, body.userId);
    if (mismatch) return mismatch;
    const taskId = String(body.taskId || "");
    const stepIndex = Number(body.stepIndex);
    if (!taskId || !Number.isInteger(stepIndex) || stepIndex < 0 || body.status !== "skipped") {
      return NextResponse.json({ ok: false, error: "Invalid step update." }, { status: 400 });
    }
    const ok = await updateUserTaskStep({
      userId: auth.userId, taskId, stepIndex, status: "skipped",
      error: String(body.error || "Skipped after an earlier failure."),
    });
    return NextResponse.json({ ok }, { status: ok ? 200 : 409 });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not update task step." }, { status: 500 });
  }
}
