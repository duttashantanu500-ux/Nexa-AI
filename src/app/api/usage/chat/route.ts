import { NextRequest, NextResponse } from "next/server";
import { getBillingSnapshot, incrementChatMessages } from "@/lib/billing";
import { LIMIT_MESSAGES } from "@/lib/plans";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 4 * 1024;

/** POST — record one or two chat messages for the signed-in user. */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (declaredLength > MAX_BODY_BYTES) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    const userId = auth.userId;
    if (!userId) return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
    if (body.by != null && (typeof body.by !== "number" || !Number.isFinite(body.by))) {
      return NextResponse.json({ ok: false, error: "Invalid usage amount." }, { status: 400 });
    }
    const by = typeof body.by === "number" ? Math.max(1, Math.min(Math.floor(body.by), 2)) : 2;
    const snap = await getBillingSnapshot(userId);
    const max = snap.limits.maxChatMessagesPerMonth;
    const used = snap.chatMessagesThisPeriod;
    if (Number.isFinite(max) && used >= max) {
      return NextResponse.json({
        ok: false, limitReached: true, error: LIMIT_MESSAGES.chat,
        chatMessages: used, maxChatMessagesPerMonth: max,
      }, { status: 429 });
    }
    const total = await incrementChatMessages(userId, by);
    return NextResponse.json({
      ok: true, chatMessages: total, maxChatMessagesPerMonth: max,
      remaining: Number.isFinite(max) ? Math.max(0, max - total) : null,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not record usage." }, { status: 500 });
  }
}

/** GET — usage snapshot for the signed-in user. */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const userId = auth.userId;
    if (!userId) return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
    const snap = await getBillingSnapshot(userId);
    const maxChat = snap.limits.maxChatMessagesPerMonth;
    return NextResponse.json({
      ok: true, planId: snap.planId,
      runsUsedThisPeriod: snap.runsUsedThisPeriod,
      maxRunsPerMonth: snap.limits.maxRunsPerMonth,
      chatMessagesThisPeriod: snap.chatMessagesThisPeriod,
      maxChatMessagesPerMonth: maxChat,
      chatRemaining: Number.isFinite(maxChat) ? Math.max(0, maxChat - snap.chatMessagesThisPeriod) : null,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not load usage." }, { status: 500 });
  }
}
