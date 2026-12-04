import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
import { updateUserTaskStatus } from "@/lib/nexa/taskStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    const parsed = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "A valid task update is required." }, { status: 400 });
    }
    const body = parsed as Record<string, unknown>;
    const mismatch = assertUserIdMatch(auth.userId, body.userId);
    if (mismatch) return mismatch;
    const taskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
    const status = typeof body.status === "string" ? body.status : "";
    if (!taskId || taskId.length > 200 || !["completed", "partial", "failed"].includes(status)) {
      return NextResponse.json({ ok: false, error: "Invalid task finalization." }, { status: 400 });
    }
    const ok = await updateUserTaskStatus({
      userId: auth.userId, taskId, status,
      resultSummary: typeof body.resultSummary === "string" ? body.resultSummary.slice(0, 4000) : "",
    });
    return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not finalize task." }, { status: 500 });
  }
}
