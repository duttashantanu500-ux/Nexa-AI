/**
 * Persist workforce tasks / steps via Supabase service role.
 * Falls back gracefully when tables are not migrated yet.
 */

import { adminDb } from "@/lib/billing";
import type { ExecutionPlan, PlanStep } from "./executionPlan";

export async function createTaskFromPlan(params: {
  userId: string;
  plan: ExecutionPlan;
  source?: "chat" | "employee" | "team" | "schedule";
  employeeId?: string;
}): Promise<{ taskId: string | null }> {
  const sb = adminDb();
  if (!sb || !params.userId) return { taskId: null };

  try {
    const { data, error } = await sb
      .from("nexa_tasks")
      .insert({
        user_id: params.userId,
        objective: params.plan.objective,
        status: "pending",
        source: params.source || "chat",
        employee_id: params.employeeId || null,
        plan: params.plan.steps,
      })
      .select("id")
      .maybeSingle();

    if (error || !data?.id) return { taskId: null };
    const taskId = String(data.id);

    const rows = (params.plan.steps || []).map((s: PlanStep, idx: number) => ({
      task_id: taskId,
      user_id: params.userId,
      step_index: idx,
      title: s.title,
      toolkit: s.toolkit || null,
      tool_slug: s.toolSlug || null,
      args: s.args || {},
      status: "pending",
      requires_approval: Boolean(s.requiresApproval),
      read_only: Boolean(s.readOnly),
    }));

    if (rows.length) {
      await sb.from("nexa_task_steps").insert(rows);
    }

    return { taskId };
  } catch {
    return { taskId: null };
  }
}

export async function updateTaskStatus(params: {
  taskId: string;
  status: string;
  resultSummary?: string;
  error?: string;
}): Promise<void> {
  const sb = adminDb();
  if (!sb || !params.taskId) return;
  try {
    const patch: Record<string, unknown> = {
      status: params.status,
      updated_at: new Date().toISOString(),
    };
    if (params.resultSummary) patch.result_summary = params.resultSummary;
    if (params.error) patch.error = params.error;
    if (
      params.status === "completed" ||
      params.status === "failed" ||
      params.status === "partial" ||
      params.status === "cancelled"
    ) {
      patch.finished_at = new Date().toISOString();
    }
    await sb.from("nexa_tasks").update(patch).eq("id", params.taskId);
  } catch {
    /* */
  }
}

export async function updateStepResult(params: {
  taskId: string;
  stepIndex: number;
  status: string;
  result?: unknown;
  resultSummary?: string;
  error?: string;
  verified?: boolean;
}): Promise<void> {
  const sb = adminDb();
  if (!sb || !params.taskId) return;
  try {
    const patch: Record<string, unknown> = {
      status: params.status,
      verified: Boolean(params.verified),
    };
    if (params.result !== undefined) patch.result = params.result;
    if (params.resultSummary) patch.result_summary = params.resultSummary;
    if (params.error) patch.error = params.error;
    if (params.status === "running") patch.started_at = new Date().toISOString();
    if (
      params.status === "completed" ||
      params.status === "failed" ||
      params.status === "partial" ||
      params.status === "cancelled" ||
      params.status === "skipped"
    ) {
      patch.finished_at = new Date().toISOString();
    }
    await sb
      .from("nexa_task_steps")
      .update(patch)
      .eq("task_id", params.taskId)
      .eq("step_index", params.stepIndex);
  } catch {
    /* */
  }
}
