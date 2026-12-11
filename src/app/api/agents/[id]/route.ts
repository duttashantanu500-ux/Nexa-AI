import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import {
  archiveAgentForUser,
  getAgentForUser,
  setAgentStatusForUser,
  upsertServerAgent,
} from "@/lib/serverAgents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const agent = await getAgentForUser(id, auth.userId);
  if (!agent) return json({ ok: false, message: "Employee not found." }, 404);
  return json({
    ok: true,
    agent: {
      id: agent.id,
      userId: agent.owner_user_id,
      name: agent.name,
      description: agent.description || "",
      purpose: agent.description || "",
      status: agent.status,
      version: agent.current_version || 1,
      steps: Array.isArray(agent.steps) ? agent.steps : [],
      schedule: agent.schedule || {
        frequency: "once",
        time: "09:00",
        timezone: "UTC",
        enabled: false,
      },
      createdAt: agent.created_at,
      updatedAt: agent.updated_at,
    },
  });
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;

  if (Number(req.headers.get("content-length") || 0) > 128 * 1024) return json({ ok: false, message: "Request is too large." }, 413);
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, message: "Invalid JSON." }, 400);
  }

  const patchSteps = Array.isArray(body.steps) ? body.steps : null;
  if ((body.name != null && String(body.name).length > 120) ||
    (body.description != null && String(body.description).length > 500) ||
    (body.purpose != null && String(body.purpose).length > 500) ||
    (patchSteps && (patchSteps.length > 30 || patchSteps.some((s: any) => !s || typeof s !== "object" || String(s.actionId || "").length > 160 || String(s.name || "").length > 120 || JSON.stringify(s.config || {}).length > 8000))) ||
    (body.schedule != null && JSON.stringify(body.schedule).length > 2000)) return json({ ok: false, message: "Employee details are too large or invalid." }, 400);

  if (typeof body.status === "string" && !body.steps && !body.name) {
    const ok = await setAgentStatusForUser(id, auth.userId, body.status);
    return json(ok ? { ok: true } : { ok: false, message: "Could not update status." }, ok ? 200 : 404);
  }

  const existing = await getAgentForUser(id, auth.userId);
  if (!existing) return json({ ok: false, message: "Employee not found." }, 404);

  const result = await upsertServerAgent({
    userId: auth.userId,
    agentId: id,
    name: body.name ? String(body.name) : existing.name,
    description: body.description != null ? String(body.description) : existing.description,
    purpose: body.purpose != null ? String(body.purpose) : existing.description,
    status: body.status ? String(body.status) : existing.status,
    steps: Array.isArray(body.steps) ? body.steps : existing.steps || [],
    schedule: body.schedule && typeof body.schedule === "object" ? body.schedule : undefined,
  });

  if (!result.ok) return json({ ok: false, message: result.error }, 400);
  return json({ ok: true, id: result.id, version: result.version });
}

export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const ok = await archiveAgentForUser(id, auth.userId);
  return json(ok ? { ok: true } : { ok: false, message: "Could not delete employee." }, ok ? 200 : 404);
}
