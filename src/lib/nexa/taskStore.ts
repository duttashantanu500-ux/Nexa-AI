/**
 * Persist workforce tasks / steps via Supabase service role.
 * Falls back gracefully when tables are not migrated yet.
 */

import { adminDb } from "@/lib/billing";
import type { ExecutionPlan, PlanStep } from "./executionPlan";

export function isWriteToolSlug(toolSlug: string): boolean {
  // Provider slugs vary widely. Uncertain actions must require owner approval.
  return /(?:^|[_-])(?:SEND|CREATE|POST|DELETE|UPDATE|WRITE|PUBLISH|INVITE|INSERT|UPLOAD|REMOVE|ARCHIVE|PATCH|ADD|MOVE|RENAME|MODIFY|COMMENT|REPLY|SCHEDULE|QUEUE|APPROVE|REJECT|ENABLE|DISABLE|EXECUTE|RUN|LIKE|UNLIKE|FOLLOW|UNFOLLOW|REACT|VOTE|SUBSCRIBE|UNSUBSCRIBE|BLOCK|UNBLOCK|PIN|UNPIN|STAR|UNSTAR|FLAG|CLOSE|ASSIGN|TRANSFER|CONNECT|DISCONNECT|START|STOP|MARK|COMPLETE|CANCEL|RESTORE|SHARE|UNSHARE|MERGE|QUALIFY|CONVERT|LOG|RECORD|MODERATE|DEPLOY|ROLLBACK|TRIGGER|PUSH)(?:$|[_-])/i.test(String(toolSlug || ""));
}

function stepNeedsApproval(step: { requiresApproval?: boolean; readOnly?: boolean; toolSlug?: string }): boolean {
  return Boolean(step.requiresApproval) || !step.readOnly || isWriteToolSlug(step.toolSlug || "");
}

/** Closed tasks cannot accept new approvals or provider executions. */
async function taskCanAcceptAction(
  sb: NonNullable<ReturnType<typeof adminDb>>,
  taskId: string,
  userId: string
): Promise<boolean> {
  const { data, error } = await sb
    .from("nexa_tasks")
    .select("status")
    .eq("id", taskId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return false;
  return !["completed", "failed", "cancelled"].includes(
    String(data.status || "").toLowerCase()
  );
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
        status: params.plan.steps.some((s) => stepNeedsApproval(s))
          ? "waiting_approval"
          : "pending",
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
      status: stepNeedsApproval(s) ? "waiting_approval" : "pending",
      requires_approval: stepNeedsApproval(s),
      read_only: Boolean(s.readOnly),
    }));

    if (rows.length) {
      const { error: stepsError } = await sb.from("nexa_task_steps").insert(rows);
      if (stepsError) {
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
  taskId: string;
  userId: string;
  status: string;
  resultSummary?: string;
  error?: string;
}): Promise<void> {
  const sb = adminDb();
  if (!sb || !params.taskId || !params.userId) return;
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
    await sb.from("nexa_tasks").update(patch).eq("id", params.taskId).eq("user_id", params.userId);
  } catch {
    /* */
  }
}

export async function updateStepResult(params: {
  taskId: string;
  userId: string;
  stepIndex: number;
  status: string;
  result?: unknown;
  resultSummary?: string;
  error?: string;
  verified?: boolean;
}): Promise<boolean> {
  const sb = adminDb();
  if (!sb || !params.taskId || !params.userId) return false;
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
    // Compare-and-set: an interrupted step may have been recovered while the
    // provider call was still in flight. Never overwrite that recovery result.
    const { data, error } = await sb
      .from("nexa_task_steps")
      .update(patch)
      .eq("task_id", params.taskId)
      .eq("step_index", params.stepIndex)
      .eq("user_id", params.userId)
      .eq("status", "running")
      .select("id")
      .maybeSingle();
    return !error && Boolean(data?.id);
  } catch {
    return false;
  }
}


/**
 * Recover stale running steps without replaying them.
 *
 * A provider may have completed a write before the server lost its response.
 * Therefore stale executions are marked failed/needs-review, never retried
 * automatically. The owner can inspect the destination before creating a new plan.
 */
export async function recoverInterruptedTaskSteps(params: {
  userId: string;
  staleAfterMs?: number;
}): Promise<{ recovered: number }> {
  const sb = adminDb();
  if (!sb || !params.userId) return { recovered: 0 };
  const staleAfterMs = Math.max(5 * 60_000, params.staleAfterMs ?? 10 * 60_000);
  const cutoff = new Date(Date.now() - staleAfterMs).toISOString();

  try {
    const { data: stale, error } = await sb
      .from("nexa_task_steps")
      .select("id, task_id, step_index")
      .eq("user_id", params.userId)
      .eq("status", "running")
      .lt("started_at", cutoff)
      .limit(100);
    if (error || !stale?.length) return { recovered: 0 };

    let recovered = 0;
    const affectedTaskIds = new Set<string>();
    for (const step of stale) {
      const { data: changed, error: updateError } = await sb
        .from("nexa_task_steps")
        .update({
          status: "failed",
          error: "Execution was interrupted. Check the destination app before retrying; the previous action may already have completed.",
          result_summary: "Interrupted — manual verification required",
          verified: false,
          finished_at: new Date().toISOString(),
        })
        .eq("id", step.id)
        .eq("user_id", params.userId)
        .eq("status", "running")
        .select("id")
        .maybeSingle();
      if (!updateError && changed?.id) {
        recovered += 1;
        affectedTaskIds.add(String(step.task_id || ""));
        await sb
          .from("nexa_tasks")
          .update({
            status: "partial",
            error: "One or more steps were interrupted and require manual verification before retrying.",
            updated_at: new Date().toISOString(),
            finished_at: new Date().toISOString(),
          })
          .eq("id", step.task_id)
          .eq("user_id", params.userId);
      }
    }
    for (const taskId of affectedTaskIds) {
      if (taskId) await syncLinkedTeamTask({ taskId, userId: params.userId });
    }
    return { recovered };
  } catch {
    return { recovered: 0 };
  }
}

/** Mark a planned write step approved by the authenticated task owner. */
export async function approveTaskStep(params: {
  taskId: string;
  stepIndex: number;
  userId: string;
  toolSlug: string;
}): Promise<{ ok: boolean; message?: string }> {
  const sb = adminDb();
  if (!sb) return { ok: false, message: "Task storage is unavailable." };
  if (!(await taskCanAcceptAction(sb, params.taskId, params.userId))) {
    return { ok: false, message: "This task is no longer active. Create a new plan to continue." };
  }
  const { data: step, error } = await sb
    .from("nexa_task_steps")
    .select("id, tool_slug, requires_approval, read_only, status")
    .eq("task_id", params.taskId)
    .eq("step_index", params.stepIndex)
    .eq("user_id", params.userId)
    .maybeSingle();
  if (error || !step) return { ok: false, message: "That task step was not found." };
  if (String(step.tool_slug || "") !== params.toolSlug) {
    return { ok: false, message: "The planned action no longer matches." };
  }
  if (!step.requires_approval && step.read_only && !isWriteToolSlug(params.toolSlug)) {
    return { ok: false, message: "This step does not require approval." };
  }
  if (step.status === "approved") return { ok: true };
  if (step.status !== "waiting_approval") {
    return { ok: false, message: "This step is not waiting for approval." };
  }
  if (params.toolSlug === "INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH" && params.stepIndex > 0) {
    const { data: prepared, error: prepareError } = await sb
      .from("nexa_task_steps")
      .select("tool_slug, status")
      .eq("task_id", params.taskId)
      .eq("step_index", params.stepIndex - 1)
      .eq("user_id", params.userId)
      .maybeSingle();
    if (
      prepareError ||
      !prepared ||
      prepared.tool_slug !== "INSTAGRAM_POST_IG_USER_MEDIA" ||
      prepared.status !== "completed"
    ) {
      return {
        ok: false,
        message: "Prepare the Instagram photo successfully before approving publication.",
      };
    }
  }
  const { data: approved, error: approveError } = await sb
    .from("nexa_task_steps")
    .update({ status: "approved", approved_at: new Date().toISOString() })
    .eq("id", step.id)
    .eq("user_id", params.userId)
    .eq("status", "waiting_approval")
    .select("id")
    .maybeSingle();
  if (approveError || !approved) {
    return { ok: false, message: "This step could not be approved. Refresh and try again." };
  }
  return { ok: true };
}

/** Atomic one-time claim prevents two requests from executing the same task step. */
export async function claimTaskStep(params: {
  taskId: string;
  stepIndex: number;
  userId: string;
  toolSlug: string;
  toolkit: string;
}): Promise<
  | { ok: true; args: Record<string, unknown>; requiresApproval: boolean }
  | { ok: false; needsApproval?: boolean; message: string }
> {
  const sb = adminDb();
  if (!sb) return { ok: false, message: "Task storage is unavailable." };
  if (!(await taskCanAcceptAction(sb, params.taskId, params.userId))) {
    return { ok: false, message: "This task is no longer active. Create a new plan to continue." };
  }
  const { data: step, error } = await sb
    .from("nexa_task_steps")
    .select("id, tool_slug, toolkit, args, requires_approval, read_only, status")
    .eq("task_id", params.taskId)
    .eq("step_index", params.stepIndex)
    .eq("user_id", params.userId)
    .maybeSingle();
  if (error || !step) return { ok: false, message: "That task step was not found." };
  if (
    String(step.tool_slug || "") !== params.toolSlug ||
    String(step.toolkit || "").toLowerCase() !== params.toolkit.toLowerCase()
  ) {
    return { ok: false, message: "The requested action does not match this task step." };
  }
  const requiresApproval = Boolean(step.requires_approval) || !Boolean(step.read_only) || isWriteToolSlug(params.toolSlug);
  const expectedStatus = requiresApproval ? "approved" : "pending";
  if (requiresApproval && step.status !== "approved") {
    return {
      ok: false,
      needsApproval: true,
      message: "This action needs your approval before it can run.",
    };
  }
  if (step.status !== expectedStatus) {
    return { ok: false, message: "This task step has already been started or completed." };
  }
  const { data: claimed, error: claimError } = await sb
    .from("nexa_task_steps")
    .update({ status: "running", started_at: new Date().toISOString() })
    .eq("id", step.id)
    .eq("user_id", params.userId)
    .eq("status", expectedStatus)
    .select("id, args")
    .maybeSingle();
  if (claimError || !claimed) {
    return { ok: false, message: "This task step has already been claimed." };
  }
  const storedArgs =
    claimed.args && typeof claimed.args === "object" && !Array.isArray(claimed.args)
      ? claimed.args as Record<string, unknown>
      : {};
  return { ok: true, args: storedArgs, requiresApproval };
}


/** Resolve the container ID from the completed, owner-scoped Instagram prepare step. */
export async function getInstagramContainerIdFromPreviousStep(params: {
  taskId: string;
  stepIndex: number;
  userId: string;
}): Promise<string | null> {
  if (!params.taskId || !params.userId || params.stepIndex < 1) return null;
  const sb = adminDb();
  if (!sb) return null;
  try {
    const { data, error } = await sb
      .from("nexa_task_steps")
      .select("tool_slug, status, result")
      .eq("task_id", params.taskId)
      .eq("step_index", params.stepIndex - 1)
      .eq("user_id", params.userId)
      .maybeSingle();
    if (
      error ||
      !data ||
      data.tool_slug !== "INSTAGRAM_POST_IG_USER_MEDIA" ||
      data.status !== "completed"
    ) return null;

    const findId = (value: unknown, depth = 0): string => {
      if (depth > 8 || value == null) return "";
      if (Array.isArray(value)) {
        for (const item of value) {
          const found = findId(item, depth + 1);
          if (found) return found;
        }
        return "";
      }
      if (typeof value !== "object") return "";
      const object = value as Record<string, unknown>;
      for (const key of ["id", "creation_id", "container_id"]) {
        const candidate = object[key];
        if (typeof candidate === "string" && /^\d{8,30}$/.test(candidate)) return candidate;
        if (typeof candidate === "number" && Number.isSafeInteger(candidate)) {
          const numeric = String(candidate);
          if (/^\d{8,30}$/.test(numeric)) return numeric;
        }
      }
      for (const [key, nested] of Object.entries(object)) {
        if (/token|secret|url|caption|text/i.test(key)) continue;
        const found = findId(nested, depth + 1);
        if (found) return found;
      }
      return "";
    };

    return findId(data.result) || null;
  } catch {
    return null;
  }
}

/** Synchronize owner-scoped persisted execution state to its linked team assignment. */
export async function syncLinkedTeamTask(params: { taskId: string; userId: string }): Promise<void> {
  const sb = adminDb();
  if (!sb || !params.taskId || !params.userId) return;
  try {
    const { data: steps, error } = await sb.from("nexa_task_steps")
      .select("status, verified, result_summary, error")
      .eq("task_id", params.taskId).eq("user_id", params.userId)
      .order("step_index", { ascending: true });
    if (error || !steps?.length) return;

    const states = steps.map((step) => String(step.status || "pending"));
    const allTerminal = states.every((status) =>
      ["completed", "partial", "failed", "cancelled", "skipped"].includes(status)
    );
    const status = states.includes("running") ? "running"
      : states.includes("waiting_approval") || states.includes("approved") ? "waiting_approval"
      : states.includes("pending") && states.some((value) =>
        ["completed", "partial", "failed", "cancelled", "skipped"].includes(value)
      ) ? "partial"
      : states.includes("pending") ? "pending"
      : allTerminal && steps.every((step) => step.status === "completed" && step.verified === true) ? "completed"
      : states.some((value) => value === "completed" || value === "partial") ? "partial"
      : "failed";
    const summary = steps.map((step) => String(step.result_summary || step.error || "").trim())
      .filter(Boolean).slice(0, 8).join(" · ").slice(0, 2000);

    await sb.from("nexa_tasks").update({
      status, result_summary: summary || null, updated_at: new Date().toISOString(),
      ...(allTerminal ? { finished_at: new Date().toISOString() } : {}),
    }).eq("id", params.taskId).eq("user_id", params.userId);

    await sb.from("nexa_team_tasks").update({
      status, result_summary: summary || (status === "waiting_approval" ? "Waiting for approval." : null),
      updated_at: new Date().toISOString(),
    }).eq("task_id", params.taskId).eq("user_id", params.userId);
  } catch {
    // A status-sync failure must not alter the verified execution result.
  }
}

