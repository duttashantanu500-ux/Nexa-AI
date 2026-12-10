import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { requiresApprovedTaskExecution } from "@/lib/connectors/approvalGuard";
import { slackListChannels, slackPostMessage } from "@/lib/connectors/providers/slack";
import { resolveSlackToken } from "@/lib/connectors/slackAuth";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;

    if (Number(req.headers.get("content-length") || 0) > 64 * 1024) return NextResponse.json({ ok: false, message: "Request is too large." }, { status: 413 });
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
    const actionId = String((body as { actionId?: string }).actionId || "").trim();
    if (requiresApprovedTaskExecution(actionId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "APPROVAL_REQUIRED",
          message: "This action needs approval in the work review before it can run.",
        },
        { status: 409 }
      );
    }
    const input = ((body as { input?: Record<string, string> }).input || {}) as Record<
      string,
      string
    >;

    if (!actionId) {
      return NextResponse.json({ ok: false, message: "Please sign in first." }, { status: 400 });
    }

    const userId = auth.userId;
    const resolved = await resolveSlackToken(userId);
    if (!resolved?.token) {
      return NextResponse.json({
        ok: false,
        message: "Connect your Slack workspace under Connections first.",
      });
    }

    let result;
    switch (actionId) {
      case "slack.post_message":
        result = await slackPostMessage({
          accessToken: resolved.token,
          channel: input.channel || "",
          text: input.text || "",
        });
        break;
      case "slack.list_channels":
        result = await slackListChannels({ accessToken: resolved.token });
        break;
      default:
        return NextResponse.json({
          ok: false,
          message: "This action is not available.",
        });
    }

    return NextResponse.json({
      ok: result.ok,
      message: result.message,
      data: result.data,
      error: result.error,
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
