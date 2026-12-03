import { NextRequest, NextResponse } from "next/server";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import {
  composioConfigured,
  composioUserId,
  executeComposioTool,
} from "@/lib/composio/client";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
import { isWriteActionSlug } from "@/lib/nexa/actionSafety";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Infer toolkit prefix from TOOL_SLUG (GMAIL_FETCH_EMAILS → gmail). */
function toolkitHintFromSlug(toolSlug: string): string {
  const s = String(toolSlug || "").toUpperCase();
  const known = [
    "GOOGLECALENDAR",
    "GOOGLEDRIVE",
    "GOOGLESHEETS",
    "GOOGLEDOCS",
    "MICROSOFTTEAMS",
    "GMAIL",
    "SLACK",
    "NOTION",
    "GITHUB",
    "OUTLOOK",
    "HUBSPOT",
    "SHOPIFY",
    "AIRTABLE",
    "LINEAR",
    "ASANA",
    "TRELLO",
    "JIRA",
    "DISCORD",
    "STRIPE",
    "ZENDESK",
    "SALESFORCE",
    "FIGMA",
    "CLICKUP",
    "MONDAY",
    "BUFFER",
    "TWITTER",
    "LINKEDIN",
    "YOUTUBE",
  ];
  for (const k of known) {
    if (s.startsWith(k + "_") || s === k) return k.toLowerCase();
  }
  return s.split("_")[0]?.toLowerCase() || "";
}

/** POST /api/composio/execute — real tool run for any connected catalogue app */
export async function POST(req: NextRequest) {
  if (!composioConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "App connections aren’t available right now. Please try again later.",
      },
      { status: 503 }
    );
  }

  try {
    const authUser = await requireAuthUser(req);
    if ("error" in authUser) return authUser.error;
    const parsed = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "A valid execution request is required." }, { status: 400 });
    }
    const body = parsed as Record<string, unknown>;
    const mismatch = assertUserIdMatch(authUser.userId, body.userId);
    if (mismatch) return mismatch;
    const userId = composioUserId(authUser.userId);
    const toolSlug = String(body.toolSlug || body.tool || "").trim();
    if (body.arguments !== undefined && (!body.arguments || typeof body.arguments !== "object" || Array.isArray(body.arguments))) {
      return NextResponse.json({ ok: false, error: "Action arguments must be an object." }, { status: 400 });
    }
    const args = body.arguments ? body.arguments as Record<string, unknown> : {};
    if (JSON.stringify(args).length > 65536) {
      return NextResponse.json({ ok: false, error: "Action arguments are too large." }, { status: 413 });
    }
    let connectedAccountId = typeof body.connectedAccountId === "string" && body.connectedAccountId.trim()
      ? body.connectedAccountId.trim()
      : undefined;
    const toolkitHint = String(body.toolkit || body.app || "")
      .toLowerCase()
      .trim();
    if (toolSlug.length > 200 || toolkitHint.length > 100 || (connectedAccountId && connectedAccountId.length > 200)) {
      return NextResponse.json({ ok: false, error: "The execution request is too large." }, { status: 413 });
    }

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

    // This legacy endpoint has no persisted approval token. Never let it
    // execute data-changing actions; those must use Nexa's approved plan flow.
    if (isWriteActionSlug(toolSlug)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Write actions must be executed from a saved Nexa plan after explicit approval.",
          status: 403,
        },
        { status: 403 }
      );
    }

    const accounts = await listUserAccounts(userId);
    const active = accounts.filter((a) =>
      isFullyConnected(a.status, a.isDisabled)
    );
    const normalizeToolkit = (value: string) =>
      value.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!active.length) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "No connected apps. Open Connections and connect an account first.",
        },
        { status: 403 }
      );
    }

    const hint = toolkitHint || toolkitHintFromSlug(toolSlug);
    const normalizedHint = normalizeToolkit(hint);

    if (connectedAccountId) {
      const owned = active.find((a) => a.id === connectedAccountId);
      if (!owned) {
        return NextResponse.json(
          { ok: false, error: "That connection is not available on your account." },
          { status: 403 }
        );
      }
      if (normalizedHint && normalizeToolkit(owned.toolkit) !== normalizedHint) {
        return NextResponse.json(
          { ok: false, error: "The selected connection does not match this action's app." },
          { status: 400 }
        );
      }
    } else if (normalizedHint) {
      const matches = active.filter(
        (a) => normalizeToolkit(a.toolkit) === normalizedHint
      );
      if (matches.length > 1) {
        return NextResponse.json(
          { ok: false, error: `Multiple ${hint} accounts are connected. Specify the connection you want to use.` },
          { status: 409 }
        );
      }
      if (matches.length === 1) {
        connectedAccountId = matches[0].id;
      } else {
        return NextResponse.json(
          { ok: false, error: `Connect ${hint} under Connections before this action can run.` },
          { status: 403 }
        );
      }
    } else if (active.length === 1) {
      connectedAccountId = active[0].id;
    } else {
      return NextResponse.json(
        { ok: false, error: "Specify which connected account this action should use." },
        { status: 409 }
      );
    }

    const result = await executeComposioTool({
      toolSlug,
      userId,
      arguments: args,
      connectedAccountId,
    });

    if (!result.ok) {
      const providerError = String(result.error || "");
      const authish = /auth|token|connect|permission|unauthorized|401|403/i.test(providerError);
      return NextResponse.json(
        { ok: false, error: authish
          ? "The connected app needs attention. Please reconnect it and try again."
          : "The connected app action failed unexpectedly. Please retry." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      result: result.data,
      toolSlug,
      connectedAccountId: connectedAccountId || null,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Tool execution failed" },
      { status: 500 }
    );
  }
}
