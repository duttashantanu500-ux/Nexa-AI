import { NextRequest, NextResponse } from "next/server";
import { notionOAuthConfigured } from "@/lib/connectors/notionAuth";
import { slackOAuthConfigured } from "@/lib/connectors/slackAuth";
import { bufferOAuthConfigured } from "@/lib/connectors/bufferAuth";
import { loadAllConnectionsForUser } from "@/lib/connectors/tokenStore";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

type StatusBody = {
  status: "connected" | "available" | "unavailable";
  message: string;
  canDisconnect: boolean;
  workspaceName?: string | null;
  connectedAt?: string;
  lastVerifiedAt?: string;
};

/**
 * Legacy batch status for residual native tokens only.
 * HubSpot and Vapi removed — use Composio marketplace for third-party apps.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const mismatch = assertUserIdMatch(auth.userId, req.nextUrl.searchParams.get("userId"));
  if (mismatch) return mismatch;
  const userId = auth.userId;

  const all = userId ? await loadAllConnectionsForUser(userId) : new Map();

  const one = (
    label: string,
    connectorId: string,
    configured: boolean
  ): StatusBody => {
    if (!configured) {
      return {
        status: "unavailable",
        message: `${label} is not set up on this site yet.`,
        canDisconnect: false,
      };
    }
    if (!userId) {
      return {
        status: "available",
        message: "Sign in, then connect.",
        canDisconnect: false,
      };
    }
    const resolved = all.get(connectorId);
    if (!resolved?.accessToken) {
      return {
        status: "available",
        message: `Connect ${label} to use it with your AI employees.`,
        canDisconnect: false,
      };
    }
    const workspace =
      (typeof resolved.workspaceName === "string" && resolved.workspaceName) ||
      null;
    return {
      status: "connected",
      message: `Your ${label} account is connected`,
      workspaceName: workspace,
      canDisconnect: true,
      connectedAt:
        typeof resolved.connectedAt === "string" ? resolved.connectedAt : undefined,
      lastVerifiedAt:
        typeof resolved.lastVerifiedAt === "string"
          ? resolved.lastVerifiedAt
          : undefined,
    };
  };

  const statuses = {
    notion: one("Notion", "notion", notionOAuthConfigured()),
    slack: one("Slack", "slack", slackOAuthConfigured()),
    buffer: one("Buffer", "buffer", bufferOAuthConfigured()),
    ideogram: one("Ideogram", "ideogram", true),
    mcp: one("Custom tools", "mcp", true),
    github: one("GitHub", "github", true),
    google: one("Google", "google", true),
  };

  return json({
    ok: true,
    statuses,
  });
}
