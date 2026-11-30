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
import { updateStepResult, updateTaskStatus } from "@/lib/nexa/taskStore";
import { formatToolResult } from "@/lib/composio/formatToolResult";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isWriteSlug(toolSlug: string): boolean {
  return /SEND|CREATE|POST|DELETE|UPDATE|WRITE|PUBLISH|INVITE|INSERT|UPLOAD|REMOVE/i.test(
    toolSlug
  );
}

/**
 * POST /api/nexa/execute-step
 * Runs a tool with verification.
 * Writes require body.confirmed === true (user explicitly approved).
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
    const body = await req.json().catch(() => ({}));
    const userId = composioUserId(String(body.userId || ""));
    const toolkit = String(body.toolkit || "").toLowerCase().trim();
    const toolSlug = String(body.toolSlug || body.tool || "").trim();
    const args =
      body.arguments && typeof body.arguments === "object"
        ? body.arguments
        : {};
    const taskId = body.taskId ? String(body.taskId) : null;
    const stepIndex =
      typeof body.stepIndex === "number" ? body.stepIndex : undefined;
    const confirmed = body.confirmed === true || body.allowWrite === true;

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

    if (isWriteSlug(toolSlug) && !confirmed) {
      return NextResponse.json(
        {
          ok: false,
          needsConfirmation: true,
          error:
            "This will change data in the app. Say “approve” or “run it” to confirm.",
          toolSlug,
          toolkit,
        },
        { status: 403 }
      );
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

    if (taskId && stepIndex !== undefined) {
      await updateStepResult({
        taskId,
        stepIndex,
        status: "running",
      });
      await updateTaskStatus({ taskId, status: "running" });
    }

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

    if (taskId && stepIndex !== undefined) {
      await updateStepResult({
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
      return NextResponse.json({
        ok: false,
        verified: false,
        status: "failed",
        error: verified.summary,
        summary: verified.summary,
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
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Execution failed." },
      { status: 500 }
    );
  }
}
