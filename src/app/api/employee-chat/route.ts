import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import {
  loadEmployeeChat,
  saveEmployeeChat,
  migrateEmployeeChatScope,
} from "@/lib/employeeChatServer";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 512 * 1024;
const MAX_SCOPE_LENGTH = 256;
const MAX_AGENT_ID_LENGTH = 128;
const MAX_MESSAGES = 200;
const MAX_MESSAGE_LENGTH = 8_000;
const MAX_THINKING_ITEMS = 20;
const MAX_THINKING_LENGTH = 1_000;

function validScope(value: unknown): value is string {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_SCOPE_LENGTH &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function validAgentId(value: unknown): value is string | null | undefined {
  return value == null ||
    (typeof value === "string" && value.length > 0 &&
      value.length <= MAX_AGENT_ID_LENGTH &&
      !/[\u0000-\u001f\u007f]/.test(value));
}

function validMessages(value: unknown): value is Array<{
  role: "user" | "assistant";
  content: string;
  thinking?: string[];
  at?: string;
}> {
  if (!Array.isArray(value) || value.length > MAX_MESSAGES) return false;
  return value.every((message) => {
    if (!message || typeof message !== "object" || Array.isArray(message)) return false;
    const item = message as Record<string, unknown>;
    if ((item.role !== "user" && item.role !== "assistant") ||
      typeof item.content !== "string" ||
      item.content.length > MAX_MESSAGE_LENGTH) return false;
    if (item.thinking !== undefined &&
      (!Array.isArray(item.thinking) ||
        item.thinking.length > MAX_THINKING_ITEMS ||
        !item.thinking.every((entry) =>
          typeof entry === "string" && entry.length <= MAX_THINKING_LENGTH
        ))) return false;
    if (item.at !== undefined &&
      (typeof item.at !== "string" || item.at.length > 64)) return false;
    return true;
  });
}

export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  const scopeId = req.nextUrl.searchParams.get("scopeId")?.trim() || "";
  if (!validScope(scopeId)) {
    return NextResponse.json({ ok: false, message: "Missing or invalid conversation." }, { status: 400 });
  }
  const messages = await loadEmployeeChat(auth.userId, scopeId);
  if (messages === null) {
    return NextResponse.json(
      { ok: false, message: "Chat history is temporarily unavailable. Your saved messages have not been changed." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
  return NextResponse.json(
    { ok: true, messages, server: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, message: "Request is too large." }, { status: 413 });
  }

  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, message: "Request is too large." }, { status: 413 });
  }

  let body: unknown;
  try {
    body = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }

  const input = body as Record<string, unknown>;
  if (!validAgentId(input.agentId)) {
    return NextResponse.json({ ok: false, message: "Invalid employee." }, { status: 400 });
  }

  if (input.migrateFrom !== undefined || input.migrateTo !== undefined) {
    if (!validScope(input.migrateFrom) || !validScope(input.migrateTo) ||
      input.migrateFrom === input.migrateTo) {
      return NextResponse.json({ ok: false, message: "Invalid conversation migration." }, { status: 400 });
    }
    const ok = await migrateEmployeeChatScope({
      userId: auth.userId,
      fromScope: input.migrateFrom,
      toScope: input.migrateTo,
      agentId: input.agentId || undefined,
    });
    return NextResponse.json({ ok }, { status: ok ? 200 : 503 });
  }

  const scopeId = typeof input.scopeId === "string" ? input.scopeId.trim() : "";
  if (!validScope(scopeId) || !validMessages(input.messages)) {
    return NextResponse.json({ ok: false, message: "Invalid conversation or messages." }, { status: 400 });
  }

  const result = await saveEmployeeChat({
    userId: auth.userId,
    scopeId,
    messages: input.messages,
    agentId: input.agentId || null,
  });
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, message: "Chat could not be saved. Please try again." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
