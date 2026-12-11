import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";

const SUPPORT_TO = "nexa.com.intelligence@gmail.com";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const maxBodyBytes = 16 * 1024;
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
    const subject = typeof body.subject === "string" ? body.subject.trim() : "";
    const description = typeof body.description === "string" ? body.description.trim() : "";
    // Identity is derived from the verified session, never from browser-supplied fields.
    const userEmail = String(auth.user.email || "").trim();
    const userName = String(auth.user.user_metadata?.name || "").trim().slice(0, 120);
    const userId = auth.userId;

    if (!subject || subject.length < 3) {
      return NextResponse.json(
        { ok: false, message: "Please enter a short subject." },
        { status: 400 }
      );
    }
    if (!description || description.length < 10) {
      return NextResponse.json(
        { ok: false, message: "Please describe the issue in a bit more detail." },
        { status: 400 }
      );
    }
    if (subject.length > 200 || description.length > 8000) {
      return NextResponse.json(
        { ok: false, message: "That message is too long. Please shorten it." },
        { status: 400 }
      );
    }

    const mailSubject = `[Nexa Support] ${subject}`;
    const mailBody = [
      description,
      "",
      "---",
      `From: ${userName || "(not provided)"}`,
      `Email: ${userEmail || "(not provided)"}`,
      `User id: ${userId || "(not provided)"}`,
      `Sent: ${new Date().toISOString()}`,
    ].join("\n");

    const mailto = `mailto:${SUPPORT_TO}?subject=${encodeURIComponent(
      mailSubject
    )}&body=${encodeURIComponent(mailBody)}`;

    // Structured log for production support visibility (no secrets)
    console.info("[support]", {
      subject: subject.slice(0, 120),
      userId: userId || null,
      userEmail: userEmail || null,
      at: new Date().toISOString(),
    });

    return NextResponse.json({
      ok: true,
      message: "Your support request is ready to send.",
      mailto,
      to: SUPPORT_TO,
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "Could not prepare your request. Please try again." },
      { status: 500 }
    );
  }
}
