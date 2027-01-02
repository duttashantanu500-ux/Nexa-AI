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
import {
  claimTaskStep,
  updateStepResult,
  updateTaskStatus,
  isWriteToolSlug,
  recoverInterruptedTaskSteps,
  getInstagramContainerIdFromPreviousStep,
  syncLinkedTeamTask,
} from "@/lib/nexa/taskStore";
import { formatToolResult } from "@/lib/composio/formatToolResult";
import { resolveToolArgs } from "@/lib/nexa/resolveArgs";
import { requireAuthUser } from "@/lib/apiAuth";
import { getLaunchIntegration } from "@/lib/composio/launchIntegrations";
import { isCrmConnector } from "@/lib/nexa/crmConnectors";
import { isAiConnector } from "@/lib/nexa/aiConnectors";
import { isSocialConnector } from "@/lib/nexa/socialConnectors";
import { isDeveloperConnector, redactDeveloperOutput } from "@/lib/nexa/developerConnectors";
import { isProductivityConnector } from "@/lib/nexa/productivityConnectors";
import { isCommunicationConnector } from "@/lib/nexa/communicationConnectors";
import { isMarketingConnector } from "@/lib/nexa/marketingConnectors";
import { isCustomerSupportConnector } from "@/lib/nexa/customerSupportConnectors";
import { isEcommerceConnector } from "@/lib/nexa/ecommerceConnectors";
import { isDataFormsConnector } from "@/lib/nexa/dataFormsConnectors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function instagramConversationContainsRecipient(
  data: unknown,
  recipientId: string
): boolean {
  if (!recipientId) return false;
  const visit = (
    value: unknown,
    insideParticipants = false,
    depth = 0
  ): boolean => {
    if (depth > 12 || value == null) return false;
    if (Array.isArray(value)) {
      return value.some((item) => visit(item, insideParticipants, depth + 1));
    }
    if (typeof value !== "object") return false;
    for (const [key, nested] of Object.entries(
      value as Record<string, unknown>
    )) {
      const normalizedKey = key.toLowerCase();
      if (
        insideParticipants &&
        ["id", "user_id", "instagram_scoped_id", "id_str"].includes(
          normalizedKey
        ) &&
        String(nested) === recipientId
      )
        return true;
      if (normalizedKey === "participants" && visit(nested, true, depth + 1))
        return true;
      if (
        nested &&
        typeof nested === "object" &&
        visit(nested, insideParticipants, depth + 1)
      )
        return true;
    }
    return false;
  };
  return visit(data);
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return NextResponse.json(
      { ok: false, error: "Sign in required." },
      { status: 401 }
    );
  }
  if (!composioConfigured()) {
    return NextResponse.json(
      { ok: false, error: "App connections aren’t available right now." },
      { status: 503 }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const userId = composioUserId(auth.userId);
    await recoverInterruptedTaskSteps({
      userId: auth.userId,
      staleAfterMs: 10 * 60_000,
    });
    const toolkit = String(body.toolkit || "").toLowerCase().trim();
    const toolSlug = String(body.toolSlug || body.tool || "").trim();
    const taskId = String(body.taskId || "").trim();
    const stepIndex = typeof body.stepIndex === "number" ? body.stepIndex : -1;
    const message = String(body.message || body.text || "").trim();

    if (!toolSlug) {
      return NextResponse.json(
        { ok: false, error: "Choose an action to run." },
        { status: 400 }
      );
    }
    if (!taskId || !Number.isInteger(stepIndex) || stepIndex < 0) {
      return NextResponse.json(
        {
          ok: false,
          needsApproval: isWriteToolSlug(toolSlug),
          error: "Create a plan before running this action.",
        },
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

    let args: Record<string, unknown> = { ...claim.args };
    const requiresApproval = claim.requiresApproval;

    if (
      toolkit === "instagram" &&
      toolSlug === "INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH" &&
      args.creation_id === "__FROM_PREVIOUS_INSTAGRAM_CONTAINER__"
    ) {
      const creationId = await getInstagramContainerIdFromPreviousStep({
        taskId,
        stepIndex,
        userId: auth.userId,
      });
      if (!creationId) {
        await updateStepResult({
          taskId,
          userId: auth.userId,
          stepIndex,
          status: "failed",
          error:
            "The Instagram photo container was not ready. Check the previous step before trying again.",
        });
        return NextResponse.json(
          {
            ok: false,
            error:
              "The Instagram photo is not ready to publish. Check the preparation step in Activity.",
          },
          { status: 409 }
        );
      }
      args.creation_id = creationId;
    }

    const accounts = await listUserAccounts(userId);
    const active = accounts.filter((a) =>
      isFullyConnected(a.status, a.isDisabled)
    );
    if (!active.length) {
      await updateStepResult({
        taskId,
        userId: auth.userId,
        stepIndex,
        status: "failed",
        error: "No connected apps.",
      });
      return NextResponse.json(
        { ok: false, error: "No connected apps. Connect an app in its chat first." },
        { status: 403 }
      );
    }

    const requestedToolkit = getLaunchIntegration(toolkit)?.slug || toolkit;
    const match = toolkit
      ? active.find((a) => {
          const integ = getLaunchIntegration(String(a.toolkit || ""));
          return (
            (integ?.slug || String(a.toolkit || "").toLowerCase()) ===
            requestedToolkit
          );
        })
      : active[0];
    if (!match) {
      await updateStepResult({
        taskId,
        userId: auth.userId,
        stepIndex,
        status: "failed",
        error: "App not connected.",
      });
      return NextResponse.json(
        { ok: false, error: `${toolkit || "App"} is not connected.` },
        { status: 403 }
      );
    }

    if (toolkit === "instagram" && toolSlug === "INSTAGRAM_SEND_TEXT_MESSAGE") {
      const recipientId = String(args.recipient_id || "");
      const conversations = await executeComposioTool({
        toolSlug: "INSTAGRAM_LIST_ALL_CONVERSATIONS",
        userId,
        arguments: {
          user_id: "me",
          limit: 100,
          fields: "id,participants,updated_time",
        },
        connectedAccountId: match.id,
        text: "list conversations",
      });
      if (
        !conversations.ok ||
        !instagramConversationContainsRecipient(conversations.data, recipientId)
      ) {
        await updateStepResult({
          taskId,
          userId: auth.userId,
          stepIndex,
          status: "failed",
          error:
            "Instagram DM recipient could not be verified in an existing conversation.",
        });
        await updateTaskStatus({
          taskId,
          userId: auth.userId,
          status: "partial",
          error: "The Instagram recipient could not be verified. No message was sent.",
        });
        return NextResponse.json(
          {
            ok: false,
            error:
              "I couldn't verify this recipient in your existing Instagram conversations. No DM was sent.",
          },
          { status: 403 }
        );
      }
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
        /* keep stored plan args */
      }
    }

    await updateTaskStatus({ taskId, userId: auth.userId, status: "running" });

    const result = await executeComposioTool({
      toolSlug,
      userId,
      arguments: args,
      connectedAccountId: match.id,
      text: message || String(claim.title || ""),
    });

    const verified = verifyToolResult({
      transportOk: result.ok,
      transportError: result.error,
      data: result.data,
      toolSlug,
    });
    const safeResult = isDeveloperConnector(toolkit)
      ? redactDeveloperOutput(result.data)
      : result.data;
    const safeSummary = isDeveloperConnector(toolkit)
      ? String(redactDeveloperOutput(verified.summary) || "")
      : verified.summary;

    await updateStepResult({
      taskId,
      userId: auth.userId,
      stepIndex,
      status: verified.status,
      result: safeResult,
      resultSummary: safeSummary,
      error: verified.status === "failed" ? safeSummary : undefined,
      verified: verified.verified,
    });

    if (toolkit === "instagram" && verified.status === "completed") {
      if (toolSlug === "INSTAGRAM_POST_IG_USER_MEDIA") {
        await updateTaskStatus({
          taskId,
          userId: auth.userId,
          status: "waiting_approval",
          resultSummary: "Photo prepared. Approve the next step to publish it.",
        });
      } else if (toolSlug === "INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH") {
        await updateTaskStatus({
          taskId,
          userId: auth.userId,
          status: "completed",
          resultSummary: "Instagram photo published and verified.",
        });
      } else if (isWriteToolSlug(toolSlug)) {
        await updateTaskStatus({
          taskId,
          userId: auth.userId,
          status: "completed",
          resultSummary: safeSummary,
        });
      }
    }

    if (
      (isCrmConnector(toolkit) ||
        isAiConnector(toolkit) ||
        (isSocialConnector(toolkit) && toolkit !== "instagram") ||
        isDeveloperConnector(toolkit) ||
        isProductivityConnector(toolkit) ||
        isCommunicationConnector(toolkit) ||
        isMarketingConnector(toolkit) ||
        isCustomerSupportConnector(toolkit) ||
        isEcommerceConnector(toolkit) ||
        isDataFormsConnector(toolkit)) &&
      verified.status === "completed"
    ) {
      await updateTaskStatus({
        taskId,
        userId: auth.userId,
        status: "completed",
        resultSummary: safeSummary,
      });
    }

    await syncLinkedTeamTask({ taskId, userId: auth.userId });

    if (!result.ok || verified.status === "failed") {
      let error = safeSummary;
      if (/required|missing|invalid|channel|parent/i.test(error || "")) {
        error = `${error} Try including the channel, email, or page in your request.`;
      }
      return NextResponse.json({
        ok: false,
        verified: false,
        status: "failed",
        error,
        summary: safeSummary,
        filled: fillNotes,
      });
    }

    return NextResponse.json({
      ok: true,
      verified: verified.verified,
      status: verified.status,
      summary: safeSummary,
      formatted: formatToolResult(safeResult),
      result: safeResult,
      toolkit: match.toolkit,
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
