import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/billing";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/nexa/teams?userId= — list teams for user */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const mismatch = assertUserIdMatch(auth.userId, req.nextUrl.searchParams.get("userId"));
  if (mismatch) return mismatch;
  const userId = auth.userId;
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
      note: "Teams are temporarily unavailable",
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
        note: "Teams are temporarily unavailable. Please try again later.",
      });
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
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "A valid team request is required." }, { status: 400 });
  }
  const mismatch = assertUserIdMatch(auth.userId, body.userId);
  if (mismatch) return mismatch;
  const userId = auth.userId;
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
  if (members.length > 100) {
    return NextResponse.json({ ok: false, error: "Choose up to 100 employees." }, { status: 400 });
  }

  const requestedEmployeeIds: string[] = Array.from(new Set<string>(members
    .map((m: any) => String(m?.employeeId || m?.employee_id || "").trim())
    .filter((id: string) => Boolean(id))));

  const sb = adminDb();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Teams are temporarily unavailable." },
      { status: 503 }
    );
  }

  try {
    if (requestedEmployeeIds.length) {
      const { data: ownedEmployees, error: employeeError } = await sb
        .from("nexa_agents")
        .select("id")
        .eq("owner_user_id", userId)
        .in("id", requestedEmployeeIds);
      const ownedIds = new Set((ownedEmployees || []).map((row: { id: string }) => String(row.id)));
      if (employeeError || requestedEmployeeIds.some((id) => !ownedIds.has(id))) {
        return NextResponse.json({ ok: false, error: "Refresh your employee list and try again." }, { status: 400 });
      }
    }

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
            "Could not create team. Please try again.",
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
