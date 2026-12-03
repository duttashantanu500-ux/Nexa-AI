import { NextRequest, NextResponse } from "next/server";
import {
  enqueueJob,
  hasServerMissions,
  upsertServerMission,
} from "@/lib/serverMissions";
import { computeNextRun, ScheduleCadence } from "@/lib/schedules";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    if (!hasServerMissions()) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Server missions not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, then run supabase/missions_schema.sql",
        },
        { status: 503 }
      );
    }

    const parsed = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "A valid mission request is required." }, { status: 400 });
    }
    const body = parsed as Record<string, unknown>;
    const mismatch = assertUserIdMatch(auth.userId, typeof body.userId === "string" ? body.userId : null);
    if (mismatch) return mismatch;
    const {
      id,
      title,
      goal,
      plan,
      researchQuery,
      scheduleCadence,
      runNow = true,
    } = body;
    const userId = auth.userId;

    if (typeof id !== "string" || !id.trim() || id.length > 200 ||
        typeof goal !== "string" || !goal.trim() || goal.length > 12000) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 });
    }

    const cadence = (scheduleCadence || null) as ScheduleCadence | null;
    const next_run_at = cadence ? computeNextRun(cadence) : null;

    const up = await upsertServerMission({
      id: id.trim(),
      user_id: userId,
      title: typeof title === "string" ? title.slice(0, 200) : goal.slice(0, 48),
      goal,
      status: runNow ? "ready" : "ready",
      progress: 0,
      plan: Array.isArray(plan) ? plan.slice(0, 100) : [],
      activity: [
        {
          id: `a_${Date.now()}`,
          text: runNow
            ? "Queued for background execution"
            : "Scheduled on server",
          at: new Date().toISOString(),
          type: "info",
        },
      ],
      research_query: typeof researchQuery === "string" ? researchQuery.slice(0, 2000) : undefined,
      schedule_cadence: cadence || undefined,
      next_run_at,
      checkpoint: {},
    });

    if (!up.ok) {
      return NextResponse.json({ ok: false, error: up.error }, { status: 500 });
    }

    if (runNow) {
      const job = await enqueueJob({ missionId: id.trim(), userId });
      if (!job.ok) {
        return NextResponse.json(
          { ok: false, error: job.error },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({
      ok: true,
      queued: runNow,
      next_run_at,
      message: runNow
        ? "Mission queued. Cron/worker will execute even if you close the tab."
        : "Mission scheduled on server.",
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "queue failed" },
      { status: 500 }
    );
  }
}
