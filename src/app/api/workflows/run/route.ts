import { NextRequest, NextResponse } from "next/server";
import { runWorkflow } from "@/lib/workflowEngine";
import type { WorkflowStep } from "@/types";
import { requireAuthUser } from "@/lib/apiAuth";
import { isWriteActionSlug } from "@/lib/nexa/actionSafety";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const body = await req.json();
    const steps = (body.steps || []) as WorkflowStep[];
    if (!Array.isArray(steps) || steps.length === 0) {
      return NextResponse.json(
        { ok: false, error: "At least one workflow step is required." },
        { status: 400 }
      );
    }
    const hasWriteAction = steps.some((step) => {
      const config = step.config || {};
      const slug = String(config.toolSlug || config.tool_slug || step.actionId || "");
      return isWriteActionSlug(slug);
    });
    if (hasWriteAction) {
      return NextResponse.json(
        { ok: false, status: "waiting_for_approval", error: "Data-changing actions must be approved from a saved plan." },
        { status: 403 }
      );
    }

    const result = await runWorkflow({
      steps,
      simulate: Boolean(body.simulate),
      connections: { userId: auth.userId },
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
