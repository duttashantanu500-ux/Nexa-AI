import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/billing";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/nexa/teams/tasks?userId=&teamId= */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return NextResponse.json({ ok: false, error: "Sign in required.", tasks: [] }, { status: 401 });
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
      console.error("[team-tasks:list]", error.code, error.message);
      return NextResponse.json({
        ok: false,
        tasks: [],
        note: "Team tasks are temporarily unavailable.",
      }, { status: 503 });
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
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > 16 * 1024) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).byteLength > 16 * 1024) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const userId = auth.userId;
  const teamId = typeof body.teamId === "string" ? body.teamId.trim().slice(0, 128) : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const employeeId = typeof (body.employeeId || body.assignedEmployeeId) === "string" ? String(body.employeeId || body.assignedEmployeeId).trim().slice(0, 128) : "";

  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Sign in required." },
      { status: 401 }
    );
  }
  if (!teamId || teamId.length > 128 || !title || title.length > 200) {
    return NextResponse.json(
      { ok: false, error: "Team and task title are required." },
      { status: 400 }
    );
  }

  const sb = adminDb();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Storage unavailable." },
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
          {
            ok: false,
            error: "That employee is not a member of this team.",
          },
          { status: 400 }
        );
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
            "Could not save the task. Please try again later.",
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
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > 8 * 1024) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).byteLength > 8 * 1024) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const userId = auth.userId;
  const taskId = typeof body.taskId === "string" ? body.taskId.trim() : typeof body.id === "string" ? body.id.trim() : "";
  const status = typeof body.status === "string" ? body.status.trim().toLowerCase() : "";

  if (!userId || !taskId || taskId.length > 128) return NextResponse.json({ ok: false, error: "Task information is required." }, { status: 400 });
  if (status !== "running") {
    return NextResponse.json({
      ok: false,
      code: "SERVER_VERIFIED_STATUS_REQUIRED",
      error: "Task results are updated after the work run is verified.",
    }, { status: 409 });
  }

  const sb = adminDb();
  if (!sb) return NextResponse.json({ ok: false, error: "Storage unavailable." }, { status: 503 });
  try {
    const { data, error } = await sb.from("nexa_team_tasks")
      .update({ status: "running", updated_at: new Date().toISOString() })
      .eq("id", taskId).eq("user_id", userId)
      .select("id, status, result_summary").maybeSingle();
    if (error || !data) return NextResponse.json({ ok: false, error: "Could not update task." }, { status: 404 });
    return NextResponse.json({ ok: true, task: data });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not update task." }, { status: 500 });
  }
}
