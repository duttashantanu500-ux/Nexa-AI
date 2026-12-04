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
import { discoverToolsForToolkit } from "@/lib/nexa/capabilityDiscovery";
import { buildSchemaAwareArgs, getToolInputSchema, getMissingRequiredSchemaFields, pickReadTool } from "@/lib/nexa/executionPlan";
import { verifyToolResult } from "@/lib/nexa/verifyResult";
import { formatToolResult } from "@/lib/composio/formatToolResult";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
import { isWriteActionSlug } from "@/lib/nexa/actionSafety";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/nexa/read-app
 * Discover a safe read tool for any connected toolkit and run it.
 */
export async function POST(req: NextRequest) {
  if (!composioConfigured()) {
    return NextResponse.json(
      { ok: false, error: "App connections aren’t available right now." },
      { status: 503 }
    );
  }

  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    const parsed = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "A valid app-read request is required." }, { status: 400 });
    }
    const body = parsed as Record<string, unknown>;
    const mismatch = assertUserIdMatch(auth.userId, typeof body.userId === "string" ? body.userId : null);
    if (mismatch) return mismatch;
    const userId = composioUserId(auth.userId);
    const toolkit = typeof body.toolkit === "string" ? body.toolkit.toLowerCase().trim() : "";
    const message = String(body.message || body.text || "list").trim();
    const requestedAccountId =
      typeof body.connectedAccountId === "string" && body.connectedAccountId.trim()
        ? body.connectedAccountId.trim()
        : undefined;
    if (requestedAccountId && requestedAccountId.length > 200) {
      return NextResponse.json({ ok: false, error: "Invalid connection selection." }, { status: 400 });
    }
    if (toolkit.length > 100 || message.length > 12000) {
      return NextResponse.json({ ok: false, error: "The app-read request is too large." }, { status: 413 });
    }

    if (!userId) {
      return NextResponse.json(
        { ok: false, error: "Sign in required." },
        { status: 401 }
      );
    }
    if (!toolkit) {
      return NextResponse.json(
        { ok: false, error: "Which app should I check?" },
        { status: 400 }
      );
    }

    const accounts = await listUserAccounts(userId);
    const active = accounts.filter((a) =>
      isFullyConnected(a.status, a.isDisabled)
    );
    const normalizeToolkit = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
    const toolkitMatches = active.filter(
      (a) => normalizeToolkit(a.toolkit) === normalizeToolkit(toolkit)
    );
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
        { ok: false, error: `Multiple ${toolkit} accounts are connected. Select the account you want Nexa to read from.` },
        { status: 409 }
      );
    }
    if (!match) {
      return NextResponse.json(
        {
          ok: false,
          error: `${toolkit} isn’t connected. Open Connections and search for it.`,
        },
        { status: 403 }
      );
    }

    const tools = await discoverToolsForToolkit(match.toolkit, message);
    const selected = pickReadTool(match.toolkit, tools, message);
    const toolSlug = selected?.slug || "";
    const args = selected
      ? buildSchemaAwareArgs(selected, message, { max_results: 10, limit: 10 })
      : {};
    const schema = selected ? getToolInputSchema(selected) : {};
    const missing = getMissingRequiredSchemaFields(schema, args);
    if (missing.length) {
      return NextResponse.json({
        ok: false,
        needsClarification: true,
        error: `To read from ${match.toolkit}, Nexa needs: ${missing.join(", ")}.`,
      }, { status: 400 });
    }

    if (!toolSlug) {
      return NextResponse.json({
        ok: false,
        error: `${match.toolkit} is connected, but no safe read action was found. Add a step on an employee with the exact action you need.`,
      });
    }

    if (isWriteActionSlug(toolSlug)) {
      return NextResponse.json(
        {
          ok: false,
          needsConfirmation: true,
          error:
            "That action changes data. Say “approve” after planning it, or run it on an employee.",
          toolSlug,
          toolkit: match.toolkit,
        },
        { status: 403 }
      );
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

    if (!result.ok || verified.status === "failed") {
      return NextResponse.json({
        ok: false,
        status: "failed",
        error: verified.summary,
        toolSlug,
        toolkit: match.toolkit,
      });
    }

    return NextResponse.json({
      ok: true,
      status: verified.status,
      summary: verified.summary,
      formatted: formatToolResult(result.data),
      toolSlug,
      toolkit: match.toolkit,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not read that app." },
      { status: 500 }
    );
  }
}
