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
import { claimTaskStep, updateStepResult, updateTaskStatus, isWriteToolSlug, recoverInterruptedTaskSteps, getInstagramContainerIdFromPreviousStep, syncLinkedTeamTask } from "@/lib/nexa/taskStore";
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


function instagramConversationContainsRecipient(data: unknown, recipientId: string): boolean {
  if (!recipientId) return false;
  const visit = (value: unknown, insideParticipants = false, depth = 0): boolean => {
    if (depth > 12 || value == null) return false;
    if (Array.isArray(value)) {
      return value.some((item) => visit(item, insideParticipants, depth + 1));
    }
    if (typeof value !== "object") return false;
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const normalizedKey = key.toLowerCase();
      if (
        insideParticipants &&
        ["id", "user_id", "instagram_scoped_id", "id_str"].includes(normalizedKey) &&
        String(nested) === recipientId
      ) return true;
      if (normalizedKey === "participants" && visit(nested, true, depth + 1)) return true;
      if (nested && typeof nested === "object" && visit(nested, insideParticipants, depth + 1)) return true;
    }
    return false;
  };
  return visit(data);
}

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

  try {
    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(declaredLength) && declaredLength > 16 * 1024) {
      return NextResponse.json({ ok: false, error: "That request is too large." }, { status: 413 });
    }
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > 16 * 1024) {
      return NextResponse.json({ ok: false, error: "That request is too large." }, { status: 413 });
    }
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    const userId = composioUserId(auth.userId);
    // Clear abandoned claims after a conservative timeout. Never replay writes automatically.
    await recoverInterruptedTaskSteps({ userId: auth.userId, staleAfterMs: 10 * 60_000 });
    const toolkit = typeof body.toolkit === "string" ? body.toolkit.toLowerCase().trim() : "";
    const toolSlug = typeof body.toolSlug === "string" ? body.toolSlug.trim()
      : typeof body.tool === "string" ? body.tool.trim() : "";
    const taskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
    const stepIndex = typeof body.stepIndex === "number" ? body.stepIndex : -1;
    const message = typeof body.message === "string" ? body.message.trim()
      : typeof body.text === "string" ? body.text.trim() : "";
    if (toolkit.length > 128 || toolSlug.length > 200 || taskId.length > 128 || message.length > 8_000) {
      return NextResponse.json({ ok: false, error: "Request details are too long." }, { status: 413 });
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
          error: "The Instagram photo container was not ready. Check the previous step before trying again.",
        });
        return NextResponse.json(
          { ok: false, error: "The Instagram photo is not ready to publish. Check the preparation step in Activity." },
          { status: 409 }
        );
      }
      args.creation_id = creationId;
    }

    const accounts = await listUserAccounts(userId);
    const active = accounts.filter((a) => isFullyConnected(a.status, a.isDisabled));
    if (!active.length) {
      await updateStepResult({ taskId, userId: auth.userId, stepIndex, status: "failed", error: "No connected apps." });
      return NextResponse.json(
        { ok: false, error: "No connected apps. Open Connections first." },
        { status: 403 }
      );
    }

    const requestedToolkit = getLaunchIntegration(toolkit)?.slug || toolkit;
    const match = toolkit
      ? active.find((a) =>
          (getLaunchIntegration(String(a.toolkit || ""))?.slug || String(a.toolkit || "").toLowerCase()) === requestedToolkit
        )
      : active[0];
    if (!match) {
      await updateStepResult({ taskId, userId: auth.userId, stepIndex, status: "failed", error: "App not connected." });
      return NextResponse.json({ ok: false, error: `${toolkit || "App"} isn’t connected.` }, { status: 403 });
    }

    if (toolkit === "instagram" && toolSlug === "INSTAGRAM_SEND_TEXT_MESSAGE") {
      const recipientId = String(args.recipient_id || "");
      const conversations = await executeComposioTool({
        toolSlug: "INSTAGRAM_LIST_ALL_CONVERSATIONS",
        userId,
        arguments: { user_id: "me", limit: 100, fields: "id,participants,updated_time" },
        connectedAccountId: match.id,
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
          error: "Instagram DM recipient could not be verified in an existing conversation.",
        });
        await updateTaskStatus({
          taskId,
          userId: auth.userId,
          status: "partial",
          error: "The Instagram recipient could not be verified. No message was sent.",
        });
        return NextResponse.json(
          { ok: false, error: "I couldn't verify this recipient in your existing Instagram conversations. Open your conversations and use the recipient ID shown there. No DM was sent." },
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
    const safeResult = isDeveloperConnector(toolkit) ? redactDeveloperOutput(result.data) : result.data;
    const safeSummary = isDeveloperConnector(toolkit)
      ? String(redactDeveloperOutput(verified.summary) || "")
      : verified.summary;

    const stepSaved = await updateStepResult({
      taskId,
      userId: auth.userId,
      stepIndex,
      status: verified.status,
      result: safeResult,
      resultSummary: safeSummary,
      error: verified.status === "failed" ? safeSummary : undefined,
      verified: verified.verified,
    });
    if (!stepSaved) {
      return NextResponse.json({
        ok: false,
        error: "The provider action may have completed, but its result could not be saved. Check the destination app and refresh Activity before retrying.",
        needsManualVerification: true,
      }, { status: 409 });
    }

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

    if ((isCrmConnector(toolkit) || isAiConnector(toolkit) || (isSocialConnector(toolkit) && toolkit !== "instagram") || isDeveloperConnector(toolkit) || isProductivityConnector(toolkit) || isCommunicationConnector(toolkit) || isMarketingConnector(toolkit) || isCustomerSupportConnector(toolkit) || isEcommerceConnector(toolkit) || isDataFormsConnector(toolkit)) && verified.status === "completed") {
      await updateTaskStatus({
        taskId,
        userId: auth.userId,
        status: "completed",
        resultSummary: safeSummary,
      });
    }

    await syncLinkedTeamTask({ taskId, userId: auth.userId });

    if (!result.ok || verified.status === "failed") {
      if (isCrmConnector(toolkit) || isAiConnector(toolkit) || (isSocialConnector(toolkit) && toolkit !== "instagram") || isDeveloperConnector(toolkit) || isCustomerSupportConnector(toolkit) || isEcommerceConnector(toolkit) || isDataFormsConnector(toolkit)) {
        await updateTaskStatus({
          taskId,
          userId: auth.userId,
          status: "partial",
          error: "The connected app action did not complete. Review the step before retrying.",
        });
      }
      if (toolkit === "instagram") {
        await updateTaskStatus({
          taskId,
          userId: auth.userId,
          status: "partial",
          error: "The Instagram action did not complete. Review the step before retrying.",
        });
      }
      let error = safeSummary;
      if (
        toolkit === "instagram" &&
        toolSlug === "INSTAGRAM_SEND_TEXT_MESSAGE" &&
        /2534022|outside.*window|messaging window|cannot initiate/i.test(error || "")
      ) {
        error = "Instagram could not send this DM because the conversation is not currently open for replies. Ask the person to message your account again, then review and send a new reply.";
      } else if (
        toolkit === "instagram" &&
        /INSTAGRAM_POST_IG_COMMENT_REPLIES|INSTAGRAM_POST_IG_MEDIA_COMMENTS/.test(toolSlug) &&
        /permission|scope|instagram_manage_comments/i.test(error || "")
      ) {
        error = "Meta has not granted comment-management permission for this connection. The comment was not sent; an approved Meta app with that permission may be required.";
      } else if (
        toolkit === "instagram" &&
        toolSlug === "INSTAGRAM_SEND_TEXT_MESSAGE" &&
        /permission|scope|instagram_business_manage_messages/i.test(error || "")
      ) {
        error = "This Instagram connection does not have messaging permission. No DM was sent; the Meta connection needs the approved messaging permission.";
      } else if (
        toolkit === "instagram" &&
        /unsupported|personal account|business account|creator account/i.test(error || "")
      ) {
        error = "Instagram publishing and messaging require a Business or Creator account linked through Meta.";
      }
      if (/required|missing|invalid|channel|parent/i.test(error || "")) {
        error = `${error} Try including the channel (#name), email, or page in your plan.`;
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
