import { NextRequest, NextResponse } from "next/server";
import { runWorkflow } from "@/lib/workflowEngine";
import type { WorkflowStep } from "@/types";
import { requireAuthUser } from "@/lib/apiAuth";
import { isWriteToolSlug } from "@/lib/nexa/taskStore";
import { readBoundedJsonObject } from "@/lib/readBoundedJson";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return NextResponse.json(
      { ok: false, error: "Sign in required." },
      { status: 401 }
    );
  }

  try {
    const parsed = await readBoundedJsonObject(req, 256 * 1024);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.message }, { status: parsed.status });
    const body = parsed.body;
    const steps = Array.isArray(body.steps) ? body.steps : [];
    if (steps.length === 0 || steps.length > 100) {
      return NextResponse.json(
        { ok: false, error: "At least one workflow step is required." },
        { status: 400 }
      );
    }

    if (steps.some((step) => !step || typeof step !== "object" || Array.isArray(step))) {
      return NextResponse.json({ ok: false, error: "Invalid workflow steps." }, { status: 400 });
    }
    const validSteps = steps as WorkflowStep[];
    if (validSteps.some((step) =>
      typeof step.actionId !== "string" ||
      step.actionId.length > 200 ||
      (step.config != null && (typeof step.config !== "object" || Array.isArray(step.config)))
    )) {
      return NextResponse.json({ ok: false, error: "Invalid workflow step details." }, { status: 400 });
    }

    // This legacy runner executes connector tools without a persisted,
    // owner-approved task-step claim. Reject mutations even if a client
    // falsifies requiresApproval=false. Use the approved Nexa task executor.
    const unapprovedWrite = validSteps.some((step) => {
      const config = (step.config || {}) as Record<string, unknown>;
      return (
        isWriteToolSlug(String(step.actionId || "")) ||
        isWriteToolSlug(String(config.toolSlug || config.tool_slug || ""))
      );
    });
    if (unapprovedWrite) {
      return NextResponse.json(
        {
          ok: false,
          code: "APPROVAL_REQUIRED",
          error: "This action needs approval in the work review before it can run.",
        },
        { status: 409 }
      );
    }
    const result = await runWorkflow({
      steps: validSteps,
      simulate: false,
      connections: {
        userId: auth.userId,
      },
    });
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json(
      {
        ok: false,
        status: "failed",
        error: err?.message || "Workflow failed",
        steps: [],
        output: "",
      },
      { status: 500 }
    );
  }
}
