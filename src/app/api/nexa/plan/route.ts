import { NextRequest, NextResponse } from "next/server";
import {
  buildExecutionPlan,
  formatPlanForChat,
} from "@/lib/nexa/executionPlan";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import { composioUserId } from "@/lib/composio/client";
import { createTaskFromPlan, syncLinkedTeamTask } from "@/lib/nexa/taskStore";
import { adminDb } from "@/lib/billing";
import { requireAuthUser } from "@/lib/apiAuth";
import { getLaunchIntegration } from "@/lib/composio/launchIntegrations";
import { verifyInstagramMediaToken } from "@/lib/composio/stagedInstagramMedia";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

/** POST /api/nexa/plan — build a real multi-step plan (no fake execution). */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  try {
    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (declaredLength > 32 * 1024) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > 32 * 1024) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    const text = typeof body.message === "string" ? body.message.trim() : typeof body.text === "string" ? body.text.trim() : "";
    const teamTaskId = typeof body.teamTaskId === "string" ? body.teamTaskId.trim() : "";
    const employeeId = typeof body.employeeId === "string" ? body.employeeId.trim() : "";
    const userId = composioUserId(auth.userId);
    if (!text) return NextResponse.json({ ok: false, error: "Message required." }, { status: 400 });
    if (text.length > 4000 || teamTaskId.length > 128 || employeeId.length > 128) return NextResponse.json({ ok: false, error: "Request details are too long." }, { status: 413 });
    let teamTask: { id: string } | null = null;
    if (teamTaskId) {
      if (!employeeId) return NextResponse.json({ ok: false, error: "Employee information is required." }, { status: 400 });
      const sb = adminDb();
      if (!sb) return NextResponse.json({ ok: false, error: "Task storage is unavailable." }, { status: 503 });
      const { data, error } = await sb.from("nexa_team_tasks")
        .select("id, assigned_employee_id").eq("id", teamTaskId)
        .eq("user_id", auth.userId).maybeSingle();
      if (error || !data) return NextResponse.json({ ok: false, error: "Team task not found." }, { status: 404 });
      if (String(data.assigned_employee_id || "") !== employeeId) return NextResponse.json({ ok: false, error: "This task is not assigned to that employee." }, { status: 403 });
      teamTask = { id: String(data.id) };
    }

    if (!text) {
      return NextResponse.json(
        { ok: false, error: "Message required." },
        { status: 400 }
      );
    }

    const connectorSlugInput =
      typeof body.connectorSlug === "string" ? body.connectorSlug.trim() : "";
    const connector = connectorSlugInput
      ? getLaunchIntegration(connectorSlugInput)
      : undefined;
    if (connectorSlugInput && !connector) {
      return NextResponse.json(
        { ok: false, error: "This app chat is not available." },
        { status: 400 }
      );
    }

    // Connected apps are resolved from the authenticated account only. Client
    // supplied connectedSlugs are display hints and must never grant access.
    let activeAccounts;
    try {
      const accounts = await listUserAccounts(userId);
      activeAccounts = accounts.filter((a) => isFullyConnected(a.status, a.isDisabled));
    } catch {
      return NextResponse.json(
        { ok: false, error: "App connections are temporarily unavailable." },
        { status: 503 }
      );
    }

    let connectedSlugs: string[];
    if (connector) {
      const connectorConnected = activeAccounts.some(
        (a) => getLaunchIntegration(String(a.toolkit || ""))?.slug === connector.slug
      );
      if (!connectorConnected) {
        return NextResponse.json(
          { ok: false, error: `Connect ${connector.name} before planning work in this chat.` },
          { status: 403 }
        );
      }
      connectedSlugs = [connector.slug];
    } else {
      connectedSlugs = activeAccounts.map(
        (a) => getLaunchIntegration(String(a.toolkit || ""))?.slug || String(a.toolkit || "")
      );
    }

    const mediaAttachmentToken =
      typeof body.mediaAttachmentToken === "string" ? body.mediaAttachmentToken : "";
    const mediaAttachment = mediaAttachmentToken
      ? verifyInstagramMediaToken(mediaAttachmentToken, auth.userId)
      : undefined;
    if (mediaAttachmentToken && !mediaAttachment) {
      return NextResponse.json(
        { ok: false, error: "That Instagram photo upload has expired. Attach the photo again." },
        { status: 403 }
      );
    }

    const plan = await buildExecutionPlan({
      text,
      connectedSlugs,
      preferredToolkit: connector?.slug,
      mediaAttachment: mediaAttachment || undefined,
      draftedCaption:
        typeof body.draftedCaption === "string"
          ? body.draftedCaption.trim().slice(0, 2200)
          : undefined,
      draftedAltText:
        typeof body.draftedAltText === "string"
          ? body.draftedAltText.trim().slice(0, 1000)
          : undefined,
    });

    if (
      connector &&
      plan.steps.some(
        (step) => getLaunchIntegration(String(step.toolkit || ""))?.slug !== connector.slug
      )
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: `This chat is only for ${connector.name}. Switch to the other app's chat for cross-app work.`,
        },
        { status: 409 }
      );
    }

    let taskId: string | null = null;
    if (userId && plan.steps.length) {
      const created = await createTaskFromPlan({
        userId: auth.userId,
        plan,
        source: teamTask ? "team" : "chat",
        employeeId: teamTask ? employeeId : undefined,
      });
      taskId = created.taskId;
      if (!taskId) return NextResponse.json({ ok: false, error: "Could not save this plan. Please try again." }, { status: 503 });
      if (teamTask) {
        const sb = adminDb();
        if (!sb) return NextResponse.json({ ok: false, error: "Task storage is unavailable." }, { status: 503 });
        const { data: linked, error: linkError } = await sb.from("nexa_team_tasks")
          .update({ task_id: taskId, status: "pending", updated_at: new Date().toISOString() })
          .eq("id", teamTask.id).eq("user_id", auth.userId)
          .eq("assigned_employee_id", employeeId).is("task_id", null)
          .select("id").maybeSingle();
        if (linkError || !linked) return NextResponse.json({ ok: false, error: "The team task could not be linked safely. Refresh it before trying again." }, { status: 409 });
        await syncLinkedTeamTask({ taskId, userId: auth.userId });
      }
    }

    return NextResponse.json({
      ok: true,
      plan,
      taskId,
      message: formatPlanForChat(plan),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not build a plan." },
      { status: 500 }
    );
  }
}
