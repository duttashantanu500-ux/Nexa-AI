import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { requiresApprovedTaskExecution } from "@/lib/connectors/approvalGuard";
import {
  bufferCreatePost,
  bufferListChannels,
  bufferListPosts,
} from "@/lib/connectors/providers/buffer";
import { resolveBufferToken } from "@/lib/connectors/bufferAuth";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;

    const maxBodyBytes = 64 * 1024;
    if (Number(req.headers.get("content-length") || 0) > maxBodyBytes) return NextResponse.json({ ok: false, message: "Request is too large." }, { status: 413 });
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > maxBodyBytes) return NextResponse.json({ ok: false, message: "Request is too large." }, { status: 413 });
    let body: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
    }
    if (!body) return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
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

    const resolved = await resolveBufferToken(auth.userId);
    if (!resolved?.token) {
      return NextResponse.json({
        ok: false,
        message:
          "Buffer is not connected or the saved login expired. Connect Buffer under Connections first.",
      });
    }

    let result;
    switch (actionId) {
      case "buffer.list_channels":
        result = await bufferListChannels({ accessToken: resolved.token });
        break;
      case "buffer.create_post":
        result = await bufferCreatePost({
          accessToken: resolved.token,
          channel: input.channel || "",
          text: input.text || "",
          scheduledAt: input.scheduled_at || input.scheduledAt || "",
        });
        break;
      case "buffer.list_posts":
        result = await bufferListPosts({
          accessToken: resolved.token,
          channel: input.channel || "",
        });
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
