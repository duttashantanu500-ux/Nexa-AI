/**
 * Persist workforce tasks / steps via Supabase service role.
 * Falls back gracefully when tables are not migrated yet.
 */

import { adminDb } from "@/lib/billing";
import type { ExecutionPlan, PlanStep } from "./executionPlan";

async function isUserTaskOpen(userId: string, taskId: string): Promise<boolean> {
  const sb = adminDb();
  if (!sb || !userId || !taskId) return false;
  try {
    const { data, error } = await sb.from("nexa_tasks")
      .select("status")
      .eq("id", taskId)
      .eq("user_id", userId)
      .maybeSingle();
    return !error && Boolean(data && ["pending", "running"].includes(String(data.status)));
  } catch {
    return false;
  }
}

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
      const { error: stepsError } = await sb.from("nexa_task_steps").insert(rows);
      if (stepsError) {
        // Never return a usable task ID when its plan steps were not persisted.
        // Best-effort rollback prevents orphaned, apparently valid tasks.
        await sb.from("nexa_tasks").delete().eq("id", taskId).eq("user_id", params.userId);
        return { taskId: null };
      }
    }

    return { taskId };
  } catch {
    return { taskId: null };
  }
}

export async function updateTaskStatus(params: {
  userId: string;
  taskId: string;
  status: string;
  resultSummary?: string;
  error?: string;
}): Promise<void> {
  const sb = adminDb();
  if (!sb || !params.userId || !params.taskId) return;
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
    await sb.from("nexa_tasks").update(patch)
      .eq("id", params.taskId).eq("user_id", params.userId)
      .in("status", ["pending", "running"]);
  } catch {
    /* */
  }
}

export async function updateStepResult(params: {
  userId: string;
  taskId: string;
  stepIndex: number;
  status: string;
  result?: unknown;
  resultSummary?: string;
  error?: string;
  verified?: boolean;
}): Promise<void> {
  const sb = adminDb();
  if (!sb || !params.userId || !params.taskId) return;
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
      .eq("user_id", params.userId)
      .eq("step_index", params.stepIndex)
      .in("status", params.status === "running" ? ["pending", "approved"] : ["running"]);
  } catch {
    /* */
  }
}


/**
 * Atomically claim a persisted read-only step before executing it.
 * The pending → running update is conditional, so concurrent requests cannot
 * both execute the same saved step.
 */
export async function claimPersistedReadStep(params: {
  userId: string;
  taskId: string;
  stepIndex: number;
  toolSlug: string;
  toolkit: string;
}): Promise<boolean> {
  const sb = adminDb();
  if (!sb || !params.userId || !params.taskId || params.taskId.length > 200 ||
      !Number.isInteger(params.stepIndex) || params.stepIndex < 0) return false;
  try {
    if (!(await isUserTaskOpen(params.userId, params.taskId))) return false;
    const { data, error } = await sb
      .from("nexa_task_steps")
      .update({ status: "running", started_at: new Date().toISOString() })
      .eq("task_id", params.taskId)
      .eq("user_id", params.userId)
      .eq("step_index", params.stepIndex)
      .eq("tool_slug", params.toolSlug)
      .ilike("toolkit", params.toolkit)
      .eq("requires_approval", false)
      .eq("read_only", true)
      .eq("status", "pending")
      .select("task_id")
      .maybeSingle();
    return !error && Boolean(data?.task_id);
  } catch {
    return false;
  }
}

/**
 * Verify a write execution against the exact persisted plan step owned by the
 * authenticated user. This prevents a generic approval from authorizing
 * caller-substituted tool names or arguments.
 */
export async function isPersistedPlanStepMatch(params: {
  userId: string;
  taskId: string;
  stepIndex: number;
  toolSlug: string;
  toolkit: string;
  args: Record<string, unknown>;
}): Promise<boolean> {
  const sb = adminDb();
  if (!sb || !params.userId || !params.taskId || !Number.isInteger(params.stepIndex)) {
    return false;
  }
  try {
    const { data, error } = await sb
      .from("nexa_task_steps")
      .select("tool_slug, toolkit, args, user_id, requires_approval, read_only")
      .eq("task_id", params.taskId)
      .eq("user_id", params.userId)
      .eq("step_index", params.stepIndex)
      .maybeSingle();
    if (error || !data || data.user_id !== params.userId) return false;
    if (!data.requires_approval || data.read_only) return false;
    if (String(data.tool_slug || "") !== params.toolSlug) return false;
    if (String(data.toolkit || "").toLowerCase() !== params.toolkit.toLowerCase()) return false;
    const stable = (value: unknown): string => {
      if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
      if (value && typeof value === "object") {
        const obj = value as Record<string, unknown>;
        return "{" + Object.keys(obj).sort().map((key) => JSON.stringify(key) + ":" + stable(obj[key])).join(",") + "}";
      }
      return JSON.stringify(value);
    };
    return stable(data.args || {}) === stable(params.args || {});
  } catch {
    return false;
  }
}


/**
 * Persist the user's explicit approval on the exact saved write step.
 * The conditional pending->approved transition makes approval one-time.
 */
export async function approvePersistedPlanStep(params: {
  userId: string;
  taskId: string;
  stepIndex: number;
  toolSlug: string;
  toolkit: string;
  args: Record<string, unknown>;
}): Promise<boolean> {
  const sb = adminDb();
  if (!sb || !params.userId || !params.taskId || params.taskId.length > 200 || !Number.isInteger(params.stepIndex) || params.stepIndex < 0) return false;
  try {
    if (!(await isUserTaskOpen(params.userId, params.taskId))) return false;
    const { data, error } = await sb
      .from("nexa_task_steps")
      .update({ status: "approved" })
      .eq("task_id", params.taskId)
      .eq("user_id", params.userId)
      .eq("step_index", params.stepIndex)
      .eq("tool_slug", params.toolSlug)
      .eq("toolkit", params.toolkit)
      .eq("args", params.args)
      .eq("requires_approval", true)
      .eq("read_only", false)
      .eq("status", "pending")
      .select("task_id")
      .maybeSingle();
    return !error && Boolean(data?.task_id);
  } catch {
    return false;
  }
}

/**
 * Atomically claim a pending approved write step for execution.
 * A successful claim changes its state to running, preventing a second request
 * from replaying the same saved approval.
 */
export async function claimPersistedPlanStep(params: {
  userId: string;
  taskId: string;
  stepIndex: number;
  toolSlug: string;
  toolkit: string;
  args: Record<string, unknown>;
}): Promise<boolean> {
  const sb = adminDb();
  if (!sb || !params.userId || !params.taskId || !Number.isInteger(params.stepIndex)) {
    return false;
  }
  try {
    if (!(await isUserTaskOpen(params.userId, params.taskId))) return false;
    const { data, error } = await sb
      .from("nexa_task_steps")
      .update({ status: "running", started_at: new Date().toISOString() })
      .eq("task_id", params.taskId)
      .eq("user_id", params.userId)
      .eq("step_index", params.stepIndex)
      .eq("tool_slug", params.toolSlug)
      .eq("toolkit", params.toolkit)
      .eq("args", params.args)
      .eq("requires_approval", true)
      .eq("read_only", false)
      .eq("status", "approved")
      .select("task_id")
      .maybeSingle();
    return !error && Boolean(data?.task_id);
  } catch {
    return false;
  }
}


/** Update a step only when it belongs to the authenticated user and task. */
export async function updateUserTaskStep(params: {
  userId: string; taskId: string; stepIndex: number; status: string; error?: string;
}): Promise<boolean> {
  const sb = adminDb();
  if (!sb || !params.userId || !params.taskId || !Number.isInteger(params.stepIndex)) return false;
  try {
    if (!(await isUserTaskOpen(params.userId, params.taskId))) return false;
    const { data, error } = await sb.from("nexa_task_steps")
      .update({
        status: params.status,
        ...(params.error ? { error: params.error } : {}),
        ...(params.status === "skipped" ? { finished_at: new Date().toISOString() } : {}),
      })
      .eq("task_id", params.taskId)
      .eq("user_id", params.userId)
      .eq("step_index", params.stepIndex)
      .eq("status", "pending")
      .select("task_id")
      .maybeSingle();
    return !error && Boolean(data?.task_id);
  } catch { return false; }
}

/** Finalize a task owned by the authenticated user. */
export async function updateUserTaskStatus(params: {
  userId: string; taskId: string; status: string; resultSummary?: string;
}): Promise<boolean> {
  const sb = adminDb();
  if (!sb || !params.userId || !params.taskId || params.taskId.length > 200) return false;
  try {
    const { data, error } = await sb.from("nexa_tasks")
      .update({
        status: params.status,
        result_summary: params.resultSummary || null,
        updated_at: new Date().toISOString(),
        finished_at: new Date().toISOString(),
      })
      .eq("id", params.taskId)
      .eq("user_id", params.userId)
      .in("status", ["pending", "running"])
      .select("id")
      .maybeSingle();
    return !error && Boolean(data?.id);
  } catch { return false; }
}

/**
 * Repair steps left in-flight after a worker crash.
 * Read-only calls can be retried. A write may already have reached its provider,
 * so it is stopped for human review and is never replayed automatically.
 */
export async function recoverInterruptedTaskSteps(staleMinutes = 5): Promise<{ retriedReads: number; stoppedWrites: number }> {
  const sb = adminDb();
  if (!sb) return { retriedReads: 0, stoppedWrites: 0 };
  const cutoff = new Date(Date.now() - Math.max(1, staleMinutes) * 60_000).toISOString();
  const { data: stale, error } = await sb.from("nexa_task_steps")
    .select("task_id,user_id,step_index,read_only")
    .eq("status", "running")
    .lt("started_at", cutoff)
    .limit(100);
  if (error || !stale?.length) return { retriedReads: 0, stoppedWrites: 0 };

  let retriedReads = 0;
  let stoppedWrites = 0;
  for (const step of stale) {
    const readOnly = step.read_only === true;
    const patch = readOnly
      ? { status: "pending", started_at: null, error: null }
      : {
          status: "failed",
          finished_at: new Date().toISOString(),
          error: "This action stopped before confirmation. Check the connected app before trying again.",
        };
    const { data: claimed, error: updateError } = await sb.from("nexa_task_steps")
      .update(patch)
      .eq("task_id", step.task_id)
      .eq("user_id", step.user_id)
      .eq("step_index", step.step_index)
      .eq("status", "running")
      .select("task_id")
      .maybeSingle();
    if (updateError || !claimed) continue;
    if (readOnly) {
      retriedReads++;
      await sb.from("nexa_tasks").update({
        status: "pending",
        updated_at: new Date().toISOString(),
      }).eq("id", step.task_id).eq("user_id", step.user_id).eq("status", "running");
    } else {
      stoppedWrites++;
      await sb.from("nexa_tasks").update({
        status: "partial",
        error: "An action was interrupted. Review its result in the connected app before continuing.",
        updated_at: new Date().toISOString(),
        finished_at: new Date().toISOString(),
      }).eq("id", step.task_id).eq("user_id", step.user_id).in("status", ["pending", "running"]);
    }
  }
  return { retriedReads, stoppedWrites };
}
