import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/billing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/nexa/teams?userId= — list teams for user */
export async function GET(req: NextRequest) {
  const userId = String(req.nextUrl.searchParams.get("userId") || "").trim();
  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Sign in required.", teams: [] },
      { status: 401 }
    );
  }

  const sb = adminDb();
  if (!sb) {
    return NextResponse.json({
      ok: true,
      teams: [],
      note: "Storage unavailable",
    });
  }

  try {
    const { data: teams, error } = await sb
      .from("nexa_teams")
      .select("id, name, objective, status, created_at, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });

    if (error) {
      // Table may not be migrated yet
      return NextResponse.json({
        ok: true,
        teams: [],
        note: "Run schema_teams.sql in Supabase to enable teams.",
      });
    }

    const list = teams || [];
    const withMembers = await Promise.all(
      list.map(async (t) => {
        const { data: members } = await sb
          .from("nexa_team_members")
          .select("employee_id, role_label, responsibilities")
          .eq("team_id", t.id);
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
  const body = await req.json().catch(() => ({}));
  const userId = String(body.userId || "").trim();
  const name = String(body.name || "").trim();
  const objective = String(body.objective || "").trim();
  const members = Array.isArray(body.members) ? body.members : [];

  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Sign in required." },
      { status: 401 }
    );
  }
  if (!name) {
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
          error:
            "Could not create team. Run schema_teams.sql in Supabase if this is the first time.",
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
        await sb.from("nexa_team_members").insert(rows);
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
