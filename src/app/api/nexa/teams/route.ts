import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/billing";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/nexa/teams — list teams for the signed-in user only */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return NextResponse.json(
      { ok: false, error: "Sign in required.", teams: [] },
      { status: 401 }
    );
  }
  const userId = auth.userId;

  const sb = adminDb();
  if (!sb) {
    return NextResponse.json({
      ok: true,
      teams: [],
      note: "Teams aren’t available right now.",
    });
  }

  try {
    const { data: teams, error } = await sb
      .from("nexa_teams")
      .select("id, name, objective, status, created_at, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });

    if (error) {
      console.error("[teams:list]", error.code, error.message);
      return NextResponse.json({
        ok: false,
        teams: [],
        note: "Teams are temporarily unavailable.",
      }, { status: 503 });
    }

    const list = teams || [];
    const withMembers = await Promise.all(
      list.map(async (t) => {
        const { data: members } = await sb
          .from("nexa_team_members")
          .select("employee_id, role_label, responsibilities")
          .eq("team_id", t.id)
          .eq("user_id", userId);
        return { ...t, members: members || [] };
      })
    );

    return NextResponse.json({ ok: true, teams: withMembers });
  } catch {
    return NextResponse.json({
      ok: true,
      teams: [],
      note: "Teams not available yet.",
    });
  }
}

/** POST — create a team with optional employee members */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return NextResponse.json(
      { ok: false, error: "Sign in required." },
      { status: 401 }
    );
  }
  const userId = auth.userId;

  if (Number(req.headers.get("content-length") || 0) > 64 * 1024) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const objective = typeof body.objective === "string" ? body.objective.trim() : "";
  const members = Array.isArray(body.members) ? body.members : [];

  if (!name || name.length > 120 || objective.length > 2000 || members.length > 20 || members.some((m: any) => !m || typeof m !== "object" || String(m.employeeId || m.employee_id || "").length > 128 || String(m.roleLabel || m.role_label || "").length > 120 || String(m.responsibilities || "").length > 1000)) {
    return NextResponse.json(
      { ok: false, error: "Team name required." },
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
    const { data: team, error } = await sb
      .from("nexa_teams")
      .insert({
        user_id: userId,
        name,
        objective,
        status: "active",
      })
      .select("id, name, objective, status")
      .maybeSingle();

    if (error || !team) {
      return NextResponse.json(
        {
          ok: false,
          error: "Could not create team. Please try again later.",
        },
        { status: 500 }
      );
    }

    if (members.length) {
      const rows = members
        .map((m: any) => ({
          team_id: team.id,
          user_id: userId,
          employee_id: String(m.employeeId || m.employee_id || ""),
          role_label: String(m.roleLabel || m.role_label || ""),
          responsibilities: String(m.responsibilities || ""),
        }))
        .filter((r: any) => r.employee_id);

      if (rows.length) {
        const employeeIds = [...new Set(rows.map((row: { employee_id: string }) => row.employee_id))];
        const { data: ownedAgents, error: agentsError } = await sb
          .from("nexa_agents")
          .select("id")
          .eq("owner_user_id", userId)
          .in("id", employeeIds);
        if (agentsError || (ownedAgents || []).length !== employeeIds.length) {
          await sb.from("nexa_teams").delete().eq("id", team.id).eq("user_id", userId);
          return NextResponse.json(
            { ok: false, error: "One or more selected employees are unavailable." },
            { status: 400 }
          );
        }
        const { error: membersError } = await sb.from("nexa_team_members").insert(rows);
        if (membersError) {
          console.error("[teams:members]", membersError.code, membersError.message);
          await sb.from("nexa_teams").delete().eq("id", team.id).eq("user_id", userId);
          return NextResponse.json(
            { ok: false, error: "Could not add team members. Please try again." },
            { status: 500 }
          );
        }
      }
    }

    return NextResponse.json({ ok: true, team });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not create team." },
      { status: 500 }
    );
  }
}
