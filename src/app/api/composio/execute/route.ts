import { NextRequest, NextResponse } from "next/server";
import { listUserAccounts } from "@/lib/composio/accounts";
import {
  composioConfigured,
  composioUserId,
  executeComposioTool,
} from "@/lib/composio/client";
import { requireAuthUser } from "@/lib/apiAuth";
import { isWriteToolSlug } from "@/lib/nexa/taskStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

/** POST /api/composio/execute — session user only */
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

  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return NextResponse.json(
      { ok: false, error: "Sign in required." },
      { status: 401 }
    );
  }

  try {
    const maxBodyBytes = 64 * 1024;
    if (Number(req.headers.get("content-length") || 0) > maxBodyBytes) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > maxBodyBytes) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    let body: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    if (!body) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    const userId = composioUserId(auth.userId);
    const toolSlug = String(body.toolSlug || body.tool || "").trim();
    const args: Record<string, unknown> =
      body.arguments && typeof body.arguments === "object" && !Array.isArray(body.arguments)
        ? body.arguments as Record<string, unknown>
        : {};
    if (JSON.stringify(args).length > 48 * 1024) return NextResponse.json({ ok: false, error: "Action details are too large." }, { status: 413 });
    let connectedAccountId = body.connectedAccountId
      ? String(body.connectedAccountId)
      : undefined;
    const toolkitHint = String(body.toolkit || body.app || "")
      .toLowerCase()
      .trim();

    if (!toolSlug) {
      return NextResponse.json(
        { ok: false, error: "Choose an action to run." },
        { status: 400 }
      );
    }

    // This legacy endpoint has no owner-approved task-step claim. Never allow
    // it to execute writes; writes must use the atomic approval-gated executor.
    if (isWriteToolSlug(toolSlug)) {
      return NextResponse.json(
        {
          ok: false,
          code: "APPROVAL_REQUIRED",
          error: "This action needs approval in the work review before it can run.",
        },
        { status: 409 }
      );
    }

    const accounts = await listUserAccounts(userId);
    const active = accounts.filter(
      (a) =>
        !a.isDisabled &&
        /ACTIVE|CONNECTED|SUCCESS/i.test(String(a.status || ""))
    );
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

    if (connectedAccountId) {
      const owned = active.find((a) => a.id === connectedAccountId);
      if (!owned) {
        return NextResponse.json(
          {
            ok: false,
            error: "That connection is not available on your account.",
          },
          { status: 403 }
        );
      }
    } else {
      const hint = toolkitHint || toolkitHintFromSlug(toolSlug);
      if (hint) {
        const match = active.find((a) => {
          const at = String(a.toolkit || "").toLowerCase();
          return at === hint || at.includes(hint) || hint.includes(at);
        });
        if (match) {
          connectedAccountId = match.id;
        } else {
          return NextResponse.json(
            {
              ok: false,
              error: `Connect ${hint} under Connections before this action can run.`,
            },
            { status: 403 }
          );
        }
      } else if (active.length === 1) {
        connectedAccountId = active[0].id;
      }
    }

    const result = await executeComposioTool({
      toolSlug,
      userId,
      arguments: args,
      connectedAccountId,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error || "Tool execution failed" },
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
