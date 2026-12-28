import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { approveTaskStep, syncLinkedTeamTask } from "@/lib/nexa/taskStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Explicit approval by the signed-in owner for one planned write step. */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > 8 * 1024) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).byteLength > 8 * 1024) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const taskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
  const toolSlug = typeof body.toolSlug === "string" ? body.toolSlug.trim() : "";
  const stepIndex = Number(body.stepIndex);

  if (!taskId || !toolSlug || !Number.isInteger(stepIndex) || stepIndex < 0) {
    return NextResponse.json({ ok: false, error: "Choose a valid planned action to approve." }, { status: 400 });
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
  await syncLinkedTeamTask({ taskId, userId: auth.userId });
  return NextResponse.json({ ok: true, message: "This planned action is approved once." });
}
