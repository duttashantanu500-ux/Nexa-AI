import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { requiresApprovedTaskExecution } from "@/lib/connectors/approvalGuard";
import {
  bufferCreatePost,
  bufferListChannels,
  bufferListPosts,
} from "@/lib/connectors/providers/buffer";
import { resolveBufferToken } from "@/lib/connectors/bufferAuth";
import { readBoundedJsonObject, asBoundedStringRecord } from "@/lib/readBoundedJson";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;

    const parsed = await readBoundedJsonObject(req, 16 * 1024);
    if (!parsed.ok) return NextResponse.json({ ok: false, message: parsed.message }, { status: parsed.status });
    const body = parsed.body;
    const actionId = typeof body.actionId === "string" ? body.actionId.trim().slice(0, 100) : "";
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
    const input = asBoundedStringRecord(body.input, 20, 4_000);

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
