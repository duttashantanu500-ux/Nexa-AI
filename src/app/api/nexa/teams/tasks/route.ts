import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/billing";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = new Set([
  "pending",
  "running",
  "waiting_approval",
  "completed",
  "partial",
  "failed",
  "cancelled",
]);

/** GET /api/nexa/teams/tasks?userId=&teamId= */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const mismatch = assertUserIdMatch(auth.userId, req.nextUrl.searchParams.get("userId"));
  if (mismatch) return mismatch;
  const userId = auth.userId;
  const teamId = String(req.nextUrl.searchParams.get("teamId") || "").trim();
  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Sign in required.", tasks: [] },
      { status: 401 }
    );
  }

  const sb = adminDb();
  if (!sb) {
    return NextResponse.json({ ok: true, tasks: [] });
  }

  try {
    let q = sb
      .from("nexa_team_tasks")
      .select(
        "id, team_id, assigned_employee_id, title, status, result_summary, created_at, updated_at"
      )
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(50);
    if (teamId) q = q.eq("team_id", teamId);
    const { data, error } = await q;
    if (error) {
      return NextResponse.json({
        ok: true,
        tasks: [],
        note: "Team tasks are temporarily unavailable. Please try again later.",
      });
    }
    return NextResponse.json({ ok: true, tasks: data || [] });
  } catch {
    return NextResponse.json({ ok: true, tasks: [] });
  }
}

/** POST — assign a task to a team member (real employee id). */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "A valid task request is required." }, { status: 400 });
  }
  const mismatch = assertUserIdMatch(auth.userId, body.userId);
  if (mismatch) return mismatch;
  const userId = auth.userId;
  const teamId = String(body.teamId || "").trim();
  const title = String(body.title || "").trim();
  const employeeId = String(
    body.employeeId || body.assignedEmployeeId || ""
  ).trim();

  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Sign in required." },
      { status: 401 }
    );
  }
  if (!teamId || !title) {
    return NextResponse.json(
      { ok: false, error: "Team and task title are required." },
      { status: 400 }
    );
  }

  const sb = adminDb();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Teams are temporarily unavailable." },
      { status: 503 }
    );
  }

  try {
    const { data: team } = await sb
      .from("nexa_teams")
      .select("id")
      .eq("id", teamId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!team) {
      return NextResponse.json(
        { ok: false, error: "Team not found." },
        { status: 404 }
      );
    }

    if (employeeId) {
      const { data: member } = await sb
        .from("nexa_team_members")
        .select("employee_id")
        .eq("team_id", teamId)
        .eq("employee_id", employeeId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!member) {
        return NextResponse.json(
          { ok: false, error: "That employee is not a member of this team." },
          { status: 400 }
        );
      }
      const { data: ownedEmployee } = await sb
        .from("nexa_agents")
        .select("id")
        .eq("id", employeeId)
        .eq("owner_user_id", userId)
        .maybeSingle();
      if (!ownedEmployee) {
        return NextResponse.json({ ok: false, error: "That employee is unavailable." }, { status: 404 });
      }
    }

    const { data: task, error } = await sb
      .from("nexa_team_tasks")
      .insert({
        team_id: teamId,
        user_id: userId,
        assigned_employee_id: employeeId || null,
        title,
        status: "pending",
      })
      .select(
        "id, team_id, assigned_employee_id, title, status, created_at"
      )
      .maybeSingle();

    if (error || !task) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Could not assign task. Please try again.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      task,
      next: employeeId
        ? {
            message:
              "Task assigned. Open the employee and Start work to execute real steps.",
            employeePath: `/agents/${employeeId}`,
          }
        : {
            message: "Task saved on the team. Assign an employee to run it.",
          },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not assign task." },
      { status: 500 }
    );
  }
}

/** PATCH — update status after a real employee run (no fake completion). */
export async function PATCH(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "A valid task update is required." }, { status: 400 });
  }
  const mismatch = assertUserIdMatch(auth.userId, body.userId);
  if (mismatch) return mismatch;
  const userId = auth.userId;
  const taskId = String(body.taskId || body.id || "").trim();
  const status = String(body.status || "").trim().toLowerCase();
  const summary = body.resultSummary != null ? String(body.resultSummary) : undefined;

  if (!userId || !taskId) {
    return NextResponse.json(
      { ok: false, error: "userId and taskId required." },
      { status: 400 }
    );
  }
  if (!ALLOWED.has(status)) {
    return NextResponse.json(
      { ok: false, error: "Invalid status." },
      { status: 400 }
    );
  }

  const sb = adminDb();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Teams are temporarily unavailable." },
      { status: 503 }
    );
  }

  try {
    const patch: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
    };
    if (summary !== undefined) patch.result_summary = summary.slice(0, 2000);

    const { data, error } = await sb
      .from("nexa_team_tasks")
      .update(patch)
      .eq("id", taskId)
      .eq("user_id", userId)
      .select("id, status, result_summary")
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json(
        { ok: false, error: "Could not update task." },
        { status: 500 }
      );
    }
    return NextResponse.json({ ok: true, task: data });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not update task." },
      { status: 500 }
    );
  }
}
