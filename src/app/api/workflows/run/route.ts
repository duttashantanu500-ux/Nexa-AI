import { NextRequest, NextResponse } from "next/server";
import { runWorkflow } from "@/lib/workflowEngine";
import type { WorkflowStep } from "@/types";
import { requireAuthUser } from "@/lib/apiAuth";
import { isWriteToolSlug } from "@/lib/nexa/taskStore";

export const maxDuration = 60;
const MAX_BODY_BYTES = 128 * 1024;

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });

  try {
    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (declaredLength > MAX_BODY_BYTES) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }

    const steps = body.steps;
    if (!Array.isArray(steps) || steps.length === 0 || steps.length > 30) {
      return NextResponse.json({ ok: false, error: "Provide between 1 and 30 valid workflow steps." }, { status: 400 });
    }
    if (steps.some((step) => !step || typeof step !== "object" || Array.isArray(step) ||
      typeof step.actionId !== "string" || !step.actionId.trim() || step.actionId.length > 200 ||
      (step.name != null && (typeof step.name !== "string" || step.name.length > 160)) ||
      (step.config != null && (typeof step.config !== "object" || Array.isArray(step.config) || JSON.stringify(step.config).length > 8000)))) {
      return NextResponse.json({ ok: false, error: "A workflow step is invalid or too large." }, { status: 400 });
    }

    // Legacy runner has no persisted owner-approved task-step claim. Reject
    // mutations even if a client falsifies requiresApproval=false.
    const unapprovedWrite = steps.some((step) => {
      const config = (step.config || {}) as Record<string, unknown>;
      return isWriteToolSlug(String(step.actionId || "")) ||
        isWriteToolSlug(String(config.toolSlug || config.tool_slug || ""));
    });
    if (unapprovedWrite) {
      return NextResponse.json({
        ok: false,
        code: "APPROVAL_REQUIRED",
        error: "This action needs approval in the work review before it can run.",
      }, { status: 409 });
    }
    const result = await runWorkflow({
      steps: steps as WorkflowStep[],
      simulate: false,
      connections: { userId: auth.userId },
    });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({
      ok: false, status: "failed", error: "Workflow failed.", steps: [], output: "",
    }, { status: 500 });
  }
}
