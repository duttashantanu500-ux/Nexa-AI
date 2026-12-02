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
import { updateStepResult, updateTaskStatus, claimPersistedPlanStep } from "@/lib/nexa/taskStore";
import { formatToolResult } from "@/lib/composio/formatToolResult";
import {
  resolveToolArgs,
} from "@/lib/nexa/resolveArgs";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isWriteSlug(toolSlug: string): boolean {
  return /SEND|CREATE|POST|DELETE|UPDATE|WRITE|PUBLISH|INVITE|INSERT|UPLOAD|REMOVE|MODIFY|TRASH|UNARCHIVE|UNSUBSCRIBE|REPLY|RESPOND|FORWARD|DRAFT|ARCHIVE|LABEL|STAR|MARK|MOVE|SHARE|ASSIGN|COMMENT|REACT|SCHEDULE|CANCEL/i.test(
    toolSlug
  );
}

/**
 * POST /api/nexa/execute-step
 * Runs a tool with arg auto-fill + verification.
 * Writes require a separate confirmation and an exact persisted plan-step match.
 */
export async function POST(req: NextRequest) {
  if (!composioConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "App connections aren’t available right now.",
      },
      { status: 503 }
    );
  }

  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    const body = await req.json().catch(() => ({}));
    const mismatch = assertUserIdMatch(auth.userId, body.userId);
    if (mismatch) return mismatch;
    const userId = composioUserId(auth.userId);
    const toolkit = String(body.toolkit || "").toLowerCase().trim();
    const toolSlug = String(body.toolSlug || body.tool || "").trim();
    let args =
      body.arguments && typeof body.arguments === "object"
        ? { ...body.arguments }
        : {};
    const taskId = body.taskId ? String(body.taskId) : null;
    const stepIndex =
      typeof body.stepIndex === "number" ? body.stepIndex : undefined;
    const message = String(body.message || body.text || "").trim();

    if (!userId) {
      return NextResponse.json(
        { ok: false, error: "Sign in required." },
        { status: 401 }
      );
    }
    if (!toolSlug) {
      return NextResponse.json(
        { ok: false, error: "Choose an action to run." },
        { status: 400 }
      );
    }

    if (isWriteSlug(toolSlug)) {
      if (!taskId || stepIndex === undefined) {
        return NextResponse.json(
          { ok: false, error: "Write actions must be executed from a saved plan with persisted approval.", status: 403 },
          { status: 403 }
        );
      }
    }

    const accounts = await listUserAccounts(userId);
    const active = accounts.filter((a) =>
      isFullyConnected(a.status, a.isDisabled)
    );
    if (!active.length) {
      return NextResponse.json(
        {
          ok: false,
          error: "No connected apps. Open Connections first.",
        },
        { status: 403 }
      );
    }

    const match = toolkit
      ? active.find(
          (a) =>
            a.toolkit === toolkit ||
            a.toolkit.includes(toolkit) ||
            toolkit.includes(a.toolkit)
        )
      : active[0];

    if (!match) {
      return NextResponse.json(
        {
          ok: false,
          error: `${toolkit || "App"} isn’t connected.`,
        },
        { status: 403 }
      );
    }

    if (isWriteSlug(toolSlug)) {
      const claimed = await claimPersistedPlanStep({
        userId,
        taskId: taskId!,
        stepIndex: stepIndex!,
        toolSlug,
        toolkit: match.toolkit,
        args,
      });
      if (!claimed) {
        return NextResponse.json(
          { ok: false, error: "No persisted approval exists for this exact action, or it has already been used. Approve a fresh plan.", status: 403 },
          { status: 403 }
        );
      }
    }

    // Write arguments must remain byte-for-byte equivalent to the approved
    // persisted plan. Resolve convenience fields only for read-only actions.
    let fillNotes: string[] = [];
    if (!isWriteSlug(toolSlug)) {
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
        /* non-fatal */
      }
    }

    if (taskId && stepIndex !== undefined) {
      await updateStepResult({
        userId: auth.userId,
        taskId,
        stepIndex,
        status: "running",
      });
      await updateTaskStatus({ userId: auth.userId, taskId, status: "running" });
    }

    let result: Awaited<ReturnType<typeof executeComposioTool>>;
    try {
      result = await executeComposioTool({
        toolSlug,
        userId,
        arguments: args,
        connectedAccountId: match.id,
      });
    } catch (executionError) {
      const errorMessage = executionError instanceof Error
        ? executionError.message
        : "The connected app action failed unexpectedly.";
      if (taskId && stepIndex !== undefined) {
        await updateStepResult({
          userId: auth.userId,
          taskId,
          stepIndex,
          status: "failed",
          resultSummary: errorMessage,
          error: errorMessage,
          verified: false,
        });
      }
      return NextResponse.json({
        ok: false,
        verified: false,
        status: "failed",
        error: errorMessage,
        summary: errorMessage,
      }, { status: 502 });
    }

    const verified = verifyToolResult({
      transportOk: result.ok,
      transportError: result.error,
      data: result.data,
      toolSlug,
    });

    if (taskId && stepIndex !== undefined) {
      await updateStepResult({
        userId: auth.userId,
        taskId,
        stepIndex,
        status: verified.status,
        result: result.data,
        resultSummary: verified.summary,
        error: verified.status === "failed" ? verified.summary : undefined,
        verified: verified.verified,
      });
    }

    if (!result.ok || verified.status === "failed") {
      // Helpful when args still incomplete
      let error = verified.summary;
      if (/required|missing|invalid|channel|parent/i.test(error || "")) {
        error = `${error} Try including the channel (#name), email, or page in your message.`;
      }
      return NextResponse.json({
        ok: false,
        verified: false,
        status: "failed",
        error,
        summary: verified.summary,
        filled: fillNotes,
        argsUsed: args,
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
      wrote: isWriteSlug(toolSlug),
      filled: fillNotes,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Execution failed." },
      { status: 500 }
    );
  }
}
