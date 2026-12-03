import { NextRequest, NextResponse } from "next/server";
import {
  getBillingSnapshot,
  incrementChatMessages,
} from "@/lib/billing";
import { LIMIT_MESSAGES } from "@/lib/plans";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST — record chat messages for a user (default +2 = user + assistant). */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    const body = await req.json().catch(() => ({}));
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ ok: false, error: "A valid usage request is required." }, { status: 400 });
    }
    const mismatch = assertUserIdMatch(auth.userId, body.userId);
    if (mismatch) return mismatch;
    const userId = auth.userId;
    const by = typeof body.by === "number" && Number.isInteger(body.by) && body.by >= 1 && body.by <= 2 ? body.by : 2;
    if (!userId) {
      return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
    }

    const snap = await getBillingSnapshot(userId);
    const max = snap.limits.maxChatMessagesPerMonth;
    const used = snap.chatMessagesThisPeriod;

    if (Number.isFinite(max) && used >= max) {
      return NextResponse.json(
        {
          ok: false,
          limitReached: true,
          error: LIMIT_MESSAGES.chat,
          chatMessages: used,
          maxChatMessagesPerMonth: max,
        },
        { status: 429 }
      );
    }

    const total = await incrementChatMessages(userId, by);
    return NextResponse.json({
      ok: true,
      chatMessages: total,
      maxChatMessagesPerMonth: max,
      remaining: Number.isFinite(max) ? Math.max(0, max - total) : null,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not record usage." }, { status: 500 });
  }
}

/** GET — usage snapshot for a user. */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;
    const mismatch = assertUserIdMatch(auth.userId, req.nextUrl.searchParams.get("userId"));
    if (mismatch) return mismatch;
    const userId = auth.userId;
    if (!userId) {
      return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
    }
    const snap = await getBillingSnapshot(userId);
    const maxChat = snap.limits.maxChatMessagesPerMonth;
    return NextResponse.json({
      ok: true,
      planId: snap.planId,
      runsUsedThisPeriod: snap.runsUsedThisPeriod,
      maxRunsPerMonth: snap.limits.maxRunsPerMonth,
      chatMessagesThisPeriod: snap.chatMessagesThisPeriod,
      maxChatMessagesPerMonth: maxChat,
      chatRemaining: Number.isFinite(maxChat)
        ? Math.max(0, maxChat - snap.chatMessagesThisPeriod)
        : null,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not load usage." }, { status: 500 });
  }
}
