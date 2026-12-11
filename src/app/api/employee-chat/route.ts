import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import {
  loadEmployeeChat,
  saveEmployeeChat,
  migrateEmployeeChatScope,
} from "@/lib/employeeChatServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  const scopeId = req.nextUrl.searchParams.get("scopeId")?.trim() || "";
  if (!scopeId) {
    return NextResponse.json({ ok: false, message: "Missing conversation." }, { status: 400 });
  }
  const messages = await loadEmployeeChat(auth.userId, scopeId);
  return NextResponse.json({ ok: true, messages, server: true });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > 2 * 1024 * 1024) {
    return NextResponse.json({ ok: false, message: "Conversation is too large." }, { status: 413 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, message: "Invalid conversation." }, { status: 400 });
  }
  const scopeId = String(body.scopeId || "").trim();
  if (scopeId.length > 200) {
    return NextResponse.json({ ok: false, message: "Invalid conversation." }, { status: 400 });
  }

  if (body.migrateFrom && body.migrateTo) {
    const ok = await migrateEmployeeChatScope({
      userId: auth.userId,
      fromScope: String(body.migrateFrom),
      toScope: String(body.migrateTo),
      agentId: body.agentId ? String(body.agentId) : undefined,
    });
    return NextResponse.json({ ok });
  }

  if (!scopeId) {
    return NextResponse.json({ ok: false, message: "Missing conversation." }, { status: 400 });
  }

  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (messages.length > 200 || messages.some((m: any) =>
    !m || !["user", "assistant"].includes(m.role) ||
    typeof m.content !== "string" || m.content.length > 8000 ||
    (m.thinking != null && (!Array.isArray(m.thinking) || m.thinking.length > 20 ||
      m.thinking.some((item: unknown) => typeof item !== "string" || item.length > 1000)))
  )) {
    return NextResponse.json({ ok: false, message: "Conversation is too large or invalid." }, { status: 400 });
  }
  const result = await saveEmployeeChat({
    userId: auth.userId,
    scopeId,
    messages,
    agentId: body.agentId ? String(body.agentId) : null,
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, message: result.error }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
