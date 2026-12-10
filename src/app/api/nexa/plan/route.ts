import { NextRequest, NextResponse } from "next/server";
import { buildExecutionPlan, formatPlanForChat } from "@/lib/nexa/executionPlan";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import { composioUserId } from "@/lib/composio/client";
import { createTaskFromPlan, syncLinkedTeamTask } from "@/lib/nexa/taskStore";
import { adminDb } from "@/lib/billing";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

/** Build and persist a plan; optionally bind it to an owned team assignment. */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const text = String(body.message || body.text || "").trim();
    const teamTaskId = String(body.teamTaskId || "").trim();
    const employeeId = String(body.employeeId || "").trim();
    const userId = composioUserId(auth.userId);
    if (!text) return NextResponse.json({ ok: false, error: "Message required." }, { status: 400 });

    let teamTask: { id: string } | null = null;
    if (teamTaskId) {
      if (!employeeId) return NextResponse.json({ ok: false, error: "Employee information is required." }, { status: 400 });
      const sb = adminDb();
      if (!sb) return NextResponse.json({ ok: false, error: "Task storage is unavailable." }, { status: 503 });
      const { data, error } = await sb.from("nexa_team_tasks")
        .select("id, assigned_employee_id").eq("id", teamTaskId)
        .eq("user_id", auth.userId).maybeSingle();
      if (error || !data) return NextResponse.json({ ok: false, error: "Team task not found." }, { status: 404 });
      if (String(data.assigned_employee_id || "") !== employeeId) {
        return NextResponse.json({ ok: false, error: "This task is not assigned to that employee." }, { status: 403 });
      }
      teamTask = { id: String(data.id) };
    }

    // Never trust browser-supplied connector names; use the signed-in user's accounts.
    const accounts = userId ? await listUserAccounts(userId) : [];
    const connectedSlugs = accounts.filter((a) => isFullyConnected(a.status, a.isDisabled)).map((a) => a.toolkit);
    const plan = await buildExecutionPlan({ text, connectedSlugs });

    let taskId: string | null = null;
    if (userId && plan.steps.length) {
      const created = await createTaskFromPlan({
        userId: auth.userId, plan, source: teamTask ? "team" : "chat",
        employeeId: teamTask ? employeeId : undefined,
      });
      taskId = created.taskId;
      if (!taskId) return NextResponse.json({ ok: false, error: "Could not save this plan. Please try again." }, { status: 503 });

      if (teamTask) {
        const sb = adminDb();
        if (!sb) return NextResponse.json({ ok: false, error: "Task storage is unavailable." }, { status: 503 });
        const { data: linked, error: linkError } = await sb.from("nexa_team_tasks")
          .update({ task_id: taskId, status: "pending", updated_at: new Date().toISOString() })
          .eq("id", teamTask.id).eq("user_id", auth.userId)
          .eq("assigned_employee_id", employeeId).is("task_id", null)
          .select("id").maybeSingle();
        if (linkError || !linked) return NextResponse.json({ ok: false, error: "The team task could not be linked safely. Refresh it before trying again." }, { status: 409 });
        await syncLinkedTeamTask({ taskId, userId: auth.userId });
      }
    }
    return NextResponse.json({ ok: true, plan, taskId, message: formatPlanForChat(plan) });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not build a plan." }, { status: 500 });
  }
}
