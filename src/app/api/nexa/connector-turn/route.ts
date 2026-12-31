import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/nexa/connector-turn
 * For a single connector chat turn:
 * 1) Try a real read against the connected app (/api/nexa/read-app logic via internal fetch)
 * 2) Fall back to conversational /api/nexa/chat if no tool result
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  try {
    const body = await req.json().catch(() => ({}));
    const message = String(body.message || "").trim();
    const toolkit = String(body.toolkit || body.connectorSlug || "").trim();
    if (!message) {
      return NextResponse.json({ ok: false, error: "Empty message" }, { status: 400 });
    }
    if (!toolkit) {
      return NextResponse.json({ ok: false, error: "Missing app chat" }, { status: 400 });
    }

    const origin = new URL(req.url).origin;
    const cookie = req.headers.get("cookie") || "";
    const authorization = req.headers.get("authorization") || "";
    const fwdHeaders: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (cookie) fwdHeaders.cookie = cookie;
    if (authorization) fwdHeaders.authorization = authorization;

    // 1) Real tool read
    try {
      const readRes = await fetch(`${origin}/api/nexa/read-app`, {
        method: "POST",
        headers: fwdHeaders,
        body: JSON.stringify({ toolkit, message, connectorSlug: toolkit }),
      });
      const readData = await readRes.json().catch(() => ({}));
      if (readData.ok && (readData.summary || readData.formatted)) {
        return NextResponse.json({
          ok: true,
          message: String(readData.summary || readData.formatted),
          source: "read-app",
          toolSlug: readData.toolSlug || null,
          toolkit: readData.toolkit || toolkit,
        });
      }
      if (readData.needsClarification && readData.error) {
        return NextResponse.json({
          ok: true,
          message: String(readData.error),
          source: "read-app-clarify",
        });
      }
      // soft failure — fall through to chat
    } catch {
      /* fall through */
    }

    // 2) Conversational fallback (drafts, questions, when tools miss)
    try {
      const chatRes = await fetch(`${origin}/api/nexa/chat`, {
        method: "POST",
        headers: fwdHeaders,
        body: JSON.stringify(body),
      });
      const chatData = await chatRes.json().catch(() => ({}));
      if (chatRes.status === 403 && chatData.limitReached) {
        return NextResponse.json(chatData, { status: 403 });
      }
      if (chatData.ok && chatData.message) {
        return NextResponse.json({
          ok: true,
          message: String(chatData.message),
          source: "chat",
        });
      }
      return NextResponse.json(
        {
          ok: false,
          error: String(chatData.error || "Could not complete that turn."),
        },
        { status: chatRes.ok ? 200 : chatRes.status }
      );
    } catch {
      return NextResponse.json(
        { ok: false, error: "Could not complete that turn." },
        { status: 500 }
      );
    }
  } catch (e) {
    console.error("[connector-turn]", e);
    return NextResponse.json(
      { ok: false, error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
