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
import { buildSchemaAwareArgs, getToolInputSchema, pickReadTool } from "@/lib/nexa/executionPlan";
import { verifyToolResult } from "@/lib/nexa/verifyResult";
import { formatToolResult } from "@/lib/composio/formatToolResult";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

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
    const body = await req.json().catch(() => ({}));
    const mismatch = assertUserIdMatch(auth.userId, body.userId);
    if (mismatch) return mismatch;
    const userId = composioUserId(auth.userId);
    const toolkit = String(body.toolkit || "").toLowerCase().trim();
    const message = String(body.message || body.text || "list").trim();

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
    const match = active.find(
      (a) =>
        a.toolkit === toolkit ||
        a.toolkit.includes(toolkit) ||
        toolkit.includes(a.toolkit)
    );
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
    const args = selected ? buildSchemaAwareArgs(selected, message, {}) : {};
    const schema = selected ? getToolInputSchema(selected) : {};
    const missing = Array.isArray(schema.required)
      ? schema.required.filter((field: unknown) => {
          const value = args[String(field)];
          return value === undefined || value === null || value === "";
        })
      : [];
    if (missing.length) {
      return NextResponse.json({
        ok: false,
        needsClarification: true,
        error: `To read from ${match.toolkit}, Nexa needs: ${missing.join(", ")}.`,
      }, { status: 400 });
    }

    if (!toolSlug) {
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort(
        (a, b) =>
          scoreReadTool(b.slug, b.name, message) -
          scoreReadTool(a.slug, a.name, message)
      );
      const best = ranked[0];
      if (best && scoreReadTool(best.slug, best.name, message) > -5) {
        toolSlug = best.slug;
      } else if (ranked.length) {
        const safe = ranked.find(
          (x) => !/send|create|post|delete|update|write|publish/i.test(x.slug)
        );
        if (safe) toolSlug = safe.slug;
      }
    }

    if (!toolSlug) {
      return NextResponse.json({
        ok: false,
        error: `${match.toolkit} is connected, but no safe read action was found. Add a step on an employee with the exact action you need.`,
      });
    }

    if (/SEND|CREATE|POST|DELETE|UPDATE|WRITE|PUBLISH|INVITE/i.test(toolSlug)) {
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
