import { NextRequest, NextResponse } from "next/server";
import {
  listUserAccounts,
  isFullyConnected,
} from "@/lib/composio/accounts";
import {
  composioConfigured,
  composioUserId,
  executeComposioTool,
} from "@/lib/composio/client";
import { verifyToolResult } from "@/lib/nexa/verifyResult";
import { claimTaskStep, updateStepResult, updateTaskStatus, isWriteToolSlug, recoverInterruptedTaskSteps, syncLinkedTeamTask } from "@/lib/nexa/taskStore";
import { formatToolResult } from "@/lib/composio/formatToolResult";
import { resolveToolArgs } from "@/lib/nexa/resolveArgs";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY_BYTES = 16 * 1024;


/**
 * POST /api/nexa/execute-step
 * Session-bound execution with arg auto-fill + verification.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
  }
  if (!composioConfigured()) {
    return NextResponse.json(
      { ok: false, error: "App connections aren’t available right now." },
      { status: 503 }
    );
  }

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
  }

  try {
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
      return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    }
    const body: Record<string, unknown> = rawBody ? JSON.parse(rawBody) : {};
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    const userId = composioUserId(auth.userId);
    // Clear abandoned claims after a conservative timeout. Never replay writes automatically.
    await recoverInterruptedTaskSteps({ userId: auth.userId, staleAfterMs: 10 * 60_000 });
    const toolkit = typeof body.toolkit === "string" ? body.toolkit.toLowerCase().trim() : "";
    const toolSlug = typeof body.toolSlug === "string" ? body.toolSlug.trim() :
      typeof body.tool === "string" ? body.tool.trim() : "";
    const taskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
    const stepIndex = typeof body.stepIndex === "number" ? body.stepIndex : -1;
    const message = typeof body.message === "string" ? body.message.trim() :
      typeof body.text === "string" ? body.text.trim() : "";

    if (toolkit.length > 80 || toolSlug.length > 160 || taskId.length > 128 || message.length > 2000) {
      return NextResponse.json({ ok: false, error: "One or more request fields are too long." }, { status: 413 });
    }
    if (!toolSlug) {
      return NextResponse.json({ ok: false, error: "Choose an action to run." }, { status: 400 });
    }
    if (!taskId || !Number.isInteger(stepIndex) || stepIndex < 0) {
      return NextResponse.json(
        { ok: false, needsApproval: isWriteToolSlug(toolSlug), error: "Create a plan before running this action." },
        { status: 409 }
      );
    }

    const claim = await claimTaskStep({
      taskId,
      stepIndex,
      userId: auth.userId,
      toolSlug,
      toolkit,
    });
    if (!claim.ok) {
      return NextResponse.json(
        {
          ok: false,
          needsApproval: Boolean(claim.needsApproval),
          error: claim.message,
        },
        { status: 409 }
      );
    }

    // Use the stored, owner-scoped plan arguments. Never accept a different write payload
    // after approval has been granted.
    let args: Record<string, unknown> = { ...claim.args };
    const requiresApproval = claim.requiresApproval;

    const accounts = await listUserAccounts(userId);
    const active = accounts.filter((a) => isFullyConnected(a.status, a.isDisabled));
    if (!active.length) {
      await updateStepResult({ taskId, userId: auth.userId, stepIndex, status: "failed", error: "No connected apps." });
      return NextResponse.json(
        { ok: false, error: "No connected apps. Open Connections first." },
        { status: 403 }
      );
    }

    const match = toolkit
      ? active.find((a) => a.toolkit === toolkit || a.toolkit.includes(toolkit) || toolkit.includes(a.toolkit))
      : active[0];
    if (!match) {
      await updateStepResult({ taskId, userId: auth.userId, stepIndex, status: "failed", error: "App not connected." });
      return NextResponse.json({ ok: false, error: `${toolkit || "App"} isn’t connected.` }, { status: 403 });
    }

    let fillNotes: string[] = [];
    if (!requiresApproval) {
      try {
        const resolved = await resolveToolArgs({
          userId,
          toolkit: match.toolkit,
          toolSlug,
          message,
          args,
        });
        args = resolved.args;
        fillNotes = resolved.notes;
      } catch {
        /* Keep the approved, stored plan arguments. */
      }
    }

    await updateTaskStatus({ taskId, userId: auth.userId, status: "running" });

    const result = await executeComposioTool({
      toolSlug,
      userId,
      arguments: args,
      connectedAccountId: match.id,
    });

    const verified = verifyToolResult({
      transportOk: result.ok,
      transportError: result.error,
      data: result.data,
      toolSlug,
    });

    await updateStepResult({
      taskId,
      userId: auth.userId,
      stepIndex,
      status: verified.status,
      result: result.data,
      resultSummary: verified.summary,
      error: verified.status === "failed" ? verified.summary : undefined,
      verified: verified.verified,
    });
    await syncLinkedTeamTask({ taskId, userId: auth.userId });

    if (!result.ok || verified.status === "failed") {
      let error = verified.summary;
      if (/required|missing|invalid|channel|parent/i.test(error || "")) {
        error = `${error} Try including the channel (#name), email, or page in your plan.`;
      }
      return NextResponse.json({
        ok: false,
        verified: false,
        status: "failed",
        error,
        summary: verified.summary,
        filled: fillNotes,
      });
    }

    return NextResponse.json({
      ok: true,
      verified: verified.verified,
      status: verified.status,
      summary: verified.summary,
      formatted: formatToolResult(result.data),
      result: result.data,
      toolkit: match.toolkit,
      toolSlug,
      wrote: requiresApproval || isWriteToolSlug(toolSlug),
      filled: fillNotes,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Execution failed." },
      { status: 500 }
    );
  }
}
