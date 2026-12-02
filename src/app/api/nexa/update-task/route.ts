import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
import { updateUserTaskStatus } from "@/lib/nexa/taskStore";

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
    const status = String(body.status || "");
    if (!taskId || !["completed", "partial", "failed"].includes(status)) {
      return NextResponse.json({ ok: false, error: "Invalid task finalization." }, { status: 400 });
    }
    const ok = await updateUserTaskStatus({
      userId: auth.userId, taskId, status,
      resultSummary: String(body.resultSummary || ""),
    });
    return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not finalize task." }, { status: 500 });
  }
}
