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
import { updateStepResult, updateTaskStatus, claimPersistedPlanStep, claimPersistedReadStep } from "@/lib/nexa/taskStore";
import { formatToolResult } from "@/lib/composio/formatToolResult";
import {
  resolveToolArgs,
} from "@/lib/nexa/resolveArgs";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
import { isWriteActionSlug } from "@/lib/nexa/actionSafety";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/nexa/execute-step
 * Runs a tool with arg auto-fill + verification.
 * Writes require a separate confirmation and an exact persisted plan-step match.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  if (!composioConfigured()) {
    return NextResponse.json({ ok: false, error: "App connections aren’t available right now." }, { status: 503 });
  }

  try {
    const parsed = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "A valid execution request is required." }, { status: 400 });
    }
    const body = parsed as Record<string, unknown>;
    const mismatch = assertUserIdMatch(auth.userId, body.userId);
    if (mismatch) return mismatch;
    const userId = composioUserId(auth.userId);
    const toolkit = typeof body.toolkit === "string" ? body.toolkit.toLowerCase().trim() : "";
    const requestedAccountId =
      typeof body.connectedAccountId === "string" && body.connectedAccountId.trim()
        ? body.connectedAccountId.trim()
        : undefined;
    if (requestedAccountId && requestedAccountId.length > 200) {
      return NextResponse.json({ ok: false, error: "Invalid connection selection." }, { status: 400 });
    }
    const toolSlug = String(body.toolSlug || body.tool || "").trim();
    if (body.arguments !== undefined && (!body.arguments || typeof body.arguments !== "object" || Array.isArray(body.arguments))) {
      return NextResponse.json({ ok: false, error: "Action arguments must be an object." }, { status: 400 });
    }
    let args = body.arguments ? { ...(body.arguments as Record<string, unknown>) } : {};
    if (JSON.stringify(args).length > 65536) {
      return NextResponse.json({ ok: false, error: "Action arguments are too large." }, { status: 413 });
    }
    const taskId = typeof body.taskId === "string" && body.taskId.trim() ? body.taskId.trim() : null;
    const stepIndex = body.stepIndex === undefined ? undefined : typeof body.stepIndex === "number" ? body.stepIndex : Number.NaN;
    if ((taskId !== null && taskId.length > 200) || (toolkit && toolkit.length > 100) || toolSlug.length > 200 ||
        (stepIndex !== undefined && (!Number.isInteger(stepIndex) || (stepIndex as number) < 0)) ||
        (taskId !== null && stepIndex === undefined) || (taskId === null && stepIndex !== undefined)) {
      return NextResponse.json({ ok: false, error: "Invalid saved action reference." }, { status: 400 });
    }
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

    if (isWriteActionSlug(toolSlug)) {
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

    const normalizeToolkit = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
    const toolkitMatches = toolkit
      ? active.filter((a) => normalizeToolkit(a.toolkit) === normalizeToolkit(toolkit))
      : [];
    const match = requestedAccountId
      ? toolkitMatches.find((a) => a.id === requestedAccountId)
      : toolkitMatches.length === 1
        ? toolkitMatches[0]
        : undefined;
    if (requestedAccountId && !match) {
      return NextResponse.json(
        { ok: false, error: "The selected connection is unavailable or does not match this app." },
        { status: 403 }
      );
    }
    if (!requestedAccountId && toolkitMatches.length > 1) {
      return NextResponse.json(
        { ok: false, error: `Multiple ${toolkit} accounts are connected. Select the intended account before executing this action.` },
        { status: 409 }
      );
    }

    if (!match) {
      return NextResponse.json(
        {
          ok: false,
          error: `${toolkit || "App"} isn’t connected.`,
        },
        { status: 403 }
      );
    }

    if (taskId && stepIndex !== undefined) {
      const claimed = isWriteActionSlug(toolSlug)
        ? await claimPersistedPlanStep({
            userId,
            taskId,
            stepIndex: stepIndex as number,
            toolSlug,
            toolkit: match.toolkit,
            args,
          })
        : await claimPersistedReadStep({
            userId,
            taskId,
            stepIndex: stepIndex as number,
            toolSlug,
            toolkit: match.toolkit,
          });
      if (!claimed) {
        return NextResponse.json(
          {
            ok: false,
            error: isWriteActionSlug(toolSlug)
              ? "No persisted approval exists for this exact action, or it has already been used. Approve a fresh plan."
              : "This saved step is unavailable or has already started. Refresh the plan before retrying.",
            status: 409,
          },
          { status: isWriteActionSlug(toolSlug) ? 403 : 409 }
        );
      }
    }

    // Write arguments must remain byte-for-byte equivalent to the approved
    // persisted plan. Resolve convenience fields only for read-only actions.
    let fillNotes: string[] = [];
    if (!isWriteActionSlug(toolSlug)) {
      try {
        const resolved = await resolveToolArgs({
          userId,
          toolkit: match.toolkit,
          toolSlug,
          accountId: match.id,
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
      // Both read and write saved steps were atomically claimed above.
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
      // Provider exceptions may contain request metadata; expose only a safe summary.
      const errorMessage = "The connected app action failed unexpectedly. Please retry or reconnect the app.";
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
      wrote: isWriteActionSlug(toolSlug),
      filled: fillNotes,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Execution failed." },
      { status: 500 }
    );
  }
}
