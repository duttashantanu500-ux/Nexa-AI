import { NextRequest, NextResponse } from "next/server";
import { ideogramVerifyKey } from "@/lib/connectors/providers/ideogram";
import { saveIdeogramKey } from "@/lib/connectors/ideogramAuth";
import { requireAuthUser } from "@/lib/apiAuth";

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    if (Number(req.headers.get("content-length") || 0) > 8 * 1024) return NextResponse.json({ ok: false, message: "Request is too large." }, { status: 413 });
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
    const userId = auth.userId;
    const apiKey = String(body.apiKey || body.key || "").trim();
    if (apiKey.length > 2000) return NextResponse.json({ ok: false, message: "Access key is too long." }, { status: 413 });

    if (!userId) {
      return NextResponse.json(
        { ok: false, message: "Please sign in first." },
        { status: 400 }
      );
    }
    if (!apiKey) {
      return NextResponse.json(
        { ok: false, message: "Paste your Ideogram access key to continue." },
        { status: 400 }
      );
    }

    const verify = await ideogramVerifyKey(apiKey);
    if (!verify.ok) {
      return NextResponse.json({
        ok: false,
        message: verify.message || "Could not verify this Ideogram access key.",
      });
    }

    const saved = await saveIdeogramKey(userId, apiKey);
    if (!saved.ok) {
      return NextResponse.json({
        ok: false,
        message: saved.message || "Could not save your connection.",
      });
    }

    return NextResponse.json({
      ok: true,
      message: "Your Ideogram account is connected.",
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
