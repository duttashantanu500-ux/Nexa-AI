import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { approveTaskStep, isWriteToolSlug } from "@/lib/nexa/taskStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Explicit approval by the signed-in owner for one planned write step. */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const taskId = String(body.taskId || "").trim();
  const toolSlug = String(body.toolSlug || "").trim();
  const stepIndex = Number(body.stepIndex);

  if (!taskId || !toolSlug || !Number.isInteger(stepIndex) || stepIndex < 0) {
    return NextResponse.json({ ok: false, error: "Choose a valid planned action to approve." }, { status: 400 });
  }
  if (!isWriteToolSlug(toolSlug)) {
    return NextResponse.json({ ok: false, error: "This action does not need write approval." }, { status: 400 });
  }

  const result = await approveTaskStep({
    taskId,
    stepIndex,
    userId: auth.userId,
    toolSlug,
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.message || "Could not approve this action." }, { status: 409 });
  }
  return NextResponse.json({ ok: true, message: "This planned action is approved once." });
}
