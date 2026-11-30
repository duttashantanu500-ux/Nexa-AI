import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/billing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/nexa/teams/tasks?userId=&teamId= */
export async function GET(req: NextRequest) {
  const userId = String(req.nextUrl.searchParams.get("userId") || "").trim();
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
        note: "Run schema_teams.sql to enable team tasks.",
      });
    }
    return NextResponse.json({ ok: true, tasks: data || [] });
  } catch {
    return NextResponse.json({ ok: true, tasks: [] });
  }
}

/**
 * POST — assign a task to a team member (real employee id).
 * Does not fake execution; opens a pending team task record.
 * Optional: link employee for Start work on their page.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const userId = String(body.userId || "").trim();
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
      { ok: false, error: "Storage unavailable." },
      { status: 503 }
    );
  }

  try {
    // Ownership check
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
            "Could not assign task. Run schema_teams.sql if tables are missing.",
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
