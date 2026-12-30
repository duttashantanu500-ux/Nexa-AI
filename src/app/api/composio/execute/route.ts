import { NextRequest, NextResponse } from "next/server";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import {
  composioConfigured,
  composioFetch,
  composioUserId,
  executeComposioTool,
} from "@/lib/composio/client";
import { requireAuthUser } from "@/lib/apiAuth";
import { isWriteToolSlug } from "@/lib/nexa/taskStore";
import { readBoundedJsonObject } from "@/lib/readBoundedJson";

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
    const parsed = await readBoundedJsonObject(req, 64 * 1024);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.message }, { status: parsed.status });
    const body = parsed.body;
    const userId = composioUserId(auth.userId);
    const toolSlug = typeof body.toolSlug === "string" ? body.toolSlug.trim()
      : typeof body.tool === "string" ? body.tool.trim() : "";
    if (toolSlug.length > 200) return NextResponse.json({ ok: false, error: "Invalid action name." }, { status: 400 });
    if (body.arguments != null && (typeof body.arguments !== "object" || Array.isArray(body.arguments))) {
      return NextResponse.json({ ok: false, error: "Invalid action arguments." }, { status: 400 });
    }
    const args = (body.arguments || {}) as Record<string, unknown>;
    let connectedAccountId = typeof body.connectedAccountId === "string"
      ? body.connectedAccountId.trim().slice(0, 128) || undefined
      : undefined;
    const toolkitHint = (typeof body.toolkit === "string" ? body.toolkit
      : typeof body.app === "string" ? body.app : "").toLowerCase().trim().slice(0, 128);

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
    const active = accounts.filter((a) => isFullyConnected(a.status, a.isDisabled));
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

    // Resolve the authoritative toolkit for every execution, including when the
    // caller supplies an account ID. A user-owned account from a different app
    // must never be usable to execute this tool.
    const metadata = await composioFetch(`/tools/${encodeURIComponent(toolSlug)}`);
    const canonicalToolkit = String(
      metadata.data?.toolkit?.slug ||
      metadata.data?.tool?.toolkit?.slug ||
      ""
    ).toLowerCase().trim();
    if (!metadata.ok || !canonicalToolkit) {
      return NextResponse.json(
        { ok: false, error: "This action could not be matched to a supported app. Please refresh the action list." },
        { status:  422 }
      );
    }
    const requestedToolkit = toolkitHint.toLowerCase().replace(/[^a-z0-9]/g, "");
    const resolvedToolkit = canonicalToolkit.replace(/[^a-z0-9]/g, "");
    if (requestedToolkit && requestedToolkit !== resolvedToolkit) {
      return NextResponse.json(
        { ok: false, error: "The selected action does not match the selected app. Refresh and try again." },
        { status: 400 }
      );
    }

    const matchingAccounts = active.filter((account) => {
      const accountToolkit = String(account.toolkit || "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      return Boolean(accountToolkit) && accountToolkit === resolvedToolkit;
    });

    if (connectedAccountId) {
      const owned = matchingAccounts.find((account) => account.id === connectedAccountId);
      if (!owned) {
        return NextResponse.json(
          {
            ok: false,
            error: "That connection is not available for this app on your account.",
          },
          { status: 403 }
        );
      }
    } else {
      const match = matchingAccounts[0];
      if (match) {
        connectedAccountId = match.id;
      } else {
        return NextResponse.json(
          {
            ok: false,
            error: `Connect ${canonicalToolkit} under Connections before this action can run.`,
          },
          { status: 403 }
        );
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
