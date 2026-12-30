import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import {
  enqueueJob,
  hasServerMissions,
  upsertServerMission,
} from "@/lib/serverMissions";
import { computeNextRun, ScheduleCadence } from "@/lib/schedules";
import { readBoundedJsonObject } from "@/lib/readBoundedJson";

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    if (!hasServerMissions()) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Scheduled work is temporarily unavailable. Please try again later.",
        },
        { status: 503 }
      );
    }

    const parsed = await readBoundedJsonObject(req, 64 * 1024);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.message }, { status: parsed.status });
    const body = parsed.body;
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const goal = typeof body.goal === "string" ? body.goal.trim() : "";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const plan = Array.isArray(body.plan) ? body.plan.slice(0, 100) : [];
    if (Array.isArray(body.plan) && (body.plan.length > 100 || plan.some((step) => !step || typeof step !== "object" || Array.isArray(step)))) {
      return NextResponse.json({ ok: false, error: "Invalid mission plan." }, { status: 400 });
    }
    const researchQuery = typeof body.researchQuery === "string" ? body.researchQuery.trim().slice(0, 2_000) : "";
    const requestedCadence = typeof body.scheduleCadence === "string" ? body.scheduleCadence : "";
    const validCadences: ScheduleCadence[] = ["once", "daily", "weekly", "monthly"];
    if (requestedCadence && !validCadences.includes(requestedCadence as ScheduleCadence)) {
      return NextResponse.json({ ok: false, error: "Choose a valid schedule." }, { status: 400 });
    }
    const scheduleCadence = requestedCadence ? requestedCadence as ScheduleCadence : null;
    const runNow = body.runNow !== false;

    if (!id || id.length > 128 || !goal || goal.length > 2_000) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 });
    }

    const cadence = (scheduleCadence || null) as ScheduleCadence | null;
    const next_run_at = cadence ? computeNextRun(cadence) : null;

    const up = await upsertServerMission({
      id,
      user_id: auth.userId,
      title: (title || goal.slice(0, 48)).slice(0, 120),
      goal,
      status: runNow ? "ready" : "ready",
      progress: 0,
      plan: plan || [],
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
      research_query: researchQuery,
      schedule_cadence: cadence || undefined,
      next_run_at,
      checkpoint: {},
    });

    if (!up.ok) {
      return NextResponse.json({ ok: false, error: up.error }, { status: 500 });
    }

    if (runNow) {
      const job = await enqueueJob({ missionId: id, userId: auth.userId });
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
