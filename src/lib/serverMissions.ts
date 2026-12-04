import { createClient } from "@supabase/supabase-js";

function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function hasServerMissions(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export async function upsertServerMission(row: {
  id: string;
  user_id: string;
  title: string;
  goal: string;
  status: string;
  progress?: number;
  plan?: unknown;
  activity?: unknown;
  deliverable?: unknown;
  result?: string;
  research_query?: string;
  error?: string;
  schedule_cadence?: string;
  next_run_at?: string | null;
  last_run_at?: string | null;
  checkpoint?: unknown;
}) {
  const sb = adminClient();
  if (!sb) return { ok: false as const, error: "supabase_not_configured" };

  const { error } = await sb.from("missions").upsert(
    {
      ...row,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );

  if (error) return { ok: false as const, error: error.message };
  return { ok: true as const };
}

export async function enqueueJob(params: {
  missionId: string;
  userId: string;
  kind?: string;
  runAfter?: string;
}) {
  const sb = adminClient();
  if (!sb) return { ok: false as const, error: "supabase_not_configured" };

  const { error } = await sb.from("job_queue").insert({
    mission_id: params.missionId,
    user_id: params.userId,
    kind: params.kind || "execute",
    status: "pending",
    run_after: params.runAfter || new Date().toISOString(),
  });

  if (error) return { ok: false as const, error: error.message };
  return { ok: true as const };
}

export async function claimDueJobs(limit = 5) {
  const sb = adminClient();
  if (!sb) return [];

  const now = new Date().toISOString();
  const { data: jobs } = await sb
    .from("job_queue")
    .select("*")
    .in("status", ["pending", "retry"])
    .lte("run_after", now)
    .order("run_after", { ascending: true })
    .limit(limit);

  if (!jobs?.length) return [];

  const claimed = [];
  for (const job of jobs) {
    const { data, error } = await sb
      .from("job_queue")
      .update({
        status: "running",
        locked_at: now,
        attempts: (job.attempts || 0) + 1,
        updated_at: now,
      })
      .eq("id", job.id)
      .in("status", ["pending", "retry"])
      .select("*")
      .maybeSingle();
    if (!error && data) claimed.push(data);
  }
  return claimed;
}

/** Recover abandoned research jobs. These jobs only read public pages, so retries are safe. */
export async function recoverStaleJobs(staleMinutes = 5): Promise<{ retried: number; stopped: number }> {
  const sb = adminClient();
  if (!sb) return { retried: 0, stopped: 0 };
  const cutoff = new Date(Date.now() - Math.max(1, staleMinutes) * 60_000).toISOString();
  const { data: stale, error } = await sb
    .from("job_queue")
    .select("id, mission_id, user_id, attempts, max_attempts")
    .eq("status", "running")
    .lt("locked_at", cutoff)
    .limit(100);
  if (error || !stale?.length) return { retried: 0, stopped: 0 };

  let retried = 0;
  let stopped = 0;
  for (const job of stale) {
    const canRetry = Number(job.attempts || 0) < Number(job.max_attempts || 3);
    const patch = canRetry
      ? {
          status: "retry",
          run_after: new Date(Date.now() + 60_000).toISOString(),
          last_error: "This task was interrupted. It will retry automatically.",
          updated_at: new Date().toISOString(),
        }
      : {
          status: "failed",
          last_error: "This task stopped after repeated interruptions. Start it again.",
          updated_at: new Date().toISOString(),
        };
    const { data: claimed, error: updateError } = await sb
      .from("job_queue")
      .update(patch)
      .eq("id", job.id)
      .eq("status", "running")
      .select("id")
      .maybeSingle();
    if (updateError || !claimed) continue;
    if (canRetry) {
      retried++;
    } else {
      stopped++;
      await sb.from("missions").update({
        status: "failed",
        error: "This task stopped after repeated interruptions. Start it again.",
        last_run_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", job.mission_id).eq("user_id", job.user_id);
    }
  }
  return { retried, stopped };
}

export async function completeJob(id: string) {
  const sb = adminClient();
  if (!sb) return;
  await sb
    .from("job_queue")
    .update({ status: "done", updated_at: new Date().toISOString() })
    .eq("id", id);
}

export async function failJob(id: string, err: string, retry = false) {
  const sb = adminClient();
  if (!sb) return;
  const runAfter = new Date(Date.now() + 60_000).toISOString();
  await sb
    .from("job_queue")
    .update({
      status: retry ? "retry" : "failed",
      last_error: err,
      run_after: retry ? runAfter : undefined,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
}

export async function getMissionRow(id: string, userId?: string) {
  const sb = adminClient();
  if (!sb) return null;
  let query = sb.from("missions").select("*").eq("id", id);
  if (userId) query = query.eq("user_id", userId);
  const { data } = await query.maybeSingle();
  return data;
}

export async function listDueScheduledMissions(limit = 10) {
  const sb = adminClient();
  if (!sb) return [];
  const now = new Date().toISOString();
  const { data } = await sb
    .from("missions")
    .select("*")
    .not("next_run_at", "is", null)
    .lte("next_run_at", now)
    .in("status", ["ready", "completed"])
    .limit(limit);
  return data || [];
}
