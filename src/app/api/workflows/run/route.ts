import { NextRequest, NextResponse } from "next/server";
import { runWorkflow } from "@/lib/workflowEngine";
import type { WorkflowStep } from "@/types";
import { requireAuthUser } from "@/lib/apiAuth";
import { isWriteToolSlug } from "@/lib/nexa/taskStore";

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
    const body = await req.json();
    const steps = (body.steps || []) as WorkflowStep[];
    if (!Array.isArray(steps) || steps.length === 0) {
      return NextResponse.json(
        { ok: false, error: "At least one workflow step is required." },
        { status: 400 }
      );
    }

    // This legacy runner executes connector tools without a persisted,
    // owner-approved task-step claim. Reject mutations even if a client
    // falsifies requiresApproval=false. Use the approved Nexa task executor.
    const unapprovedWrite = steps.some((step) => {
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
      steps,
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
