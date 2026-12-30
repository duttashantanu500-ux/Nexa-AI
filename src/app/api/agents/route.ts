import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import {
  listAgentsForUser,
  loadAgentSteps,
  upsertServerAgent,
  getAgentForUser,
} from "@/lib/serverAgents";
import {
  ensureFreeSubscription,
  getBillingSnapshot,
} from "@/lib/billing";
import { LIMIT_MESSAGES } from "@/lib/plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  try {
    const rows = await listAgentsForUser(auth.userId);
    const agents = await Promise.all(
      rows.map(async (a) => {
        const full = await getAgentForUser(a.id, auth.userId);
        const steps = full?.steps || (await loadAgentSteps(a.id, a.current_version));
        return {
          id: a.id,
          userId: a.owner_user_id,
          name: a.name,
          description: a.description || "",
          purpose: a.description || "",
          status: a.status || "active",
          version: a.current_version || 1,
          steps,
          schedule: full?.schedule || {
            frequency: "once",
            enabled: false,
          },
          createdAt: a.created_at,
          updatedAt: a.updated_at,
        };
      })
    );
    return json({ ok: true, agents, serverConfigured: true });
  } catch (e) {
    console.error("[api/agents GET]", e);
    return json({ ok: false, agents: [], serverConfigured: true, message: "Could not load employees." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  const maxBodyBytes = 256 * 1024;
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) return json({ ok: false, message: "Request is too large." }, 413);
  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).byteLength > maxBodyBytes) return json({ ok: false, message: "Request is too large." }, 413);
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ ok: false, message: "Invalid request." }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ ok: false, message: "Invalid JSON." }, 400);
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" ? body.description : "";
  const purpose = typeof body.purpose === "string" ? body.purpose : "";
  const steps = Array.isArray(body.steps) ? body.steps : [];
  if (!name) return json({ ok: false, message: "Name is required." }, 400);
  if (name.length > 120 || description.length > 500 || purpose.length > 500 || steps.length > 100) {
    return json({ ok: false, message: "Employee details are too long." }, 413);
  }
  if (steps.some((step) => !step || typeof step !== "object" || Array.isArray(step))) {
    return json({ ok: false, message: "Invalid employee steps." }, 400);
  }
  if (body.schedule != null && (typeof body.schedule !== "object" || Array.isArray(body.schedule))) {
    return json({ ok: false, message: "Invalid schedule details." }, 400);
  }

  // New hires only — updates to an existing employee skip the seat check
  const existingId = body.id ? String(body.id) : "";
  const isNewHire = !existingId;
  if (isNewHire) {
    await ensureFreeSubscription(auth.userId);
    const snap = await getBillingSnapshot(auth.userId);
    const current = await listAgentsForUser(auth.userId);
    if (current.length >= snap.limits.maxAgents) {
      return json(
        {
          ok: false,
          limitReached: true,
          message: LIMIT_MESSAGES.agents,
          agentsUsed: current.length,
          maxAgents: snap.limits.maxAgents,
        },
        403
      );
    }
  }

  const result = await upsertServerAgent({
    userId: auth.userId,
    agentId: existingId || undefined,
    name,
    description: description || undefined,
    purpose: purpose || undefined,
    status: body.status ? String(body.status) : "active",
    steps,
    schedule: body.schedule && typeof body.schedule === "object" ? body.schedule : undefined,
  });

  if (!result.ok) {
    return json({ ok: false, message: result.error }, 400);
  }
  return json({ ok: true, id: result.id, version: result.version });
}
