import { NextRequest, NextResponse } from "next/server";
import {
  buildExecutionPlan,
  formatPlanForChat,
} from "@/lib/nexa/executionPlan";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import { composioUserId } from "@/lib/composio/client";
import { createTaskFromPlan } from "@/lib/nexa/taskStore";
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
    const body = await req.json().catch(() => ({}));
    const text = String(body.message || body.text || "").trim();
    const userId = composioUserId(auth.userId);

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
        userId,
        plan,
        source: "chat",
      });
      taskId = created.taskId;
      if (!taskId) {
        return NextResponse.json(
          { ok: false, error: "Could not save this plan. Please try again." },
          { status: 503 }
        );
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
