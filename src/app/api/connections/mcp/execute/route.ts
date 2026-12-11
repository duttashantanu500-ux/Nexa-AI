import { NextRequest, NextResponse } from "next/server";
import { executeApprovedMcpTool } from "@/lib/connectors/mcpAuth";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;

    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (declaredLength > 32 * 1024) return NextResponse.json({ ok: false, message: "Request is too large." }, { status: 413 });
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > 32 * 1024) return NextResponse.json({ ok: false, message: "Request is too large." }, { status: 413 });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
    }
    const mismatch = assertUserIdMatch(
      auth.userId,
      typeof body.userId === "string" ? body.userId : undefined
    );
    if (mismatch) return mismatch;

    const toolName = (typeof body.toolName === "string" ? body.toolName : typeof body.actionId === "string" ? body.actionId : "").trim();
    if (!toolName || toolName.length > 200) return NextResponse.json({ ok: false, message: "Tool name is invalid." }, { status: 400 });
    const args =
      body.args && typeof body.args === "object" && !Array.isArray(body.args)
        ? (body.args as Record<string, unknown>)
        : body.input && typeof body.input === "object" && !Array.isArray(body.input)
          ? (body.input as Record<string, unknown>)
          : {};

    if (new TextEncoder().encode(JSON.stringify(args)).byteLength > 24 * 1024) {
      return NextResponse.json({ ok: false, message: "Action details are too large." }, { status: 413 });
    }

    const name = toolName.startsWith("mcp.") ? toolName.slice(4) : toolName;

    const result = await executeApprovedMcpTool({
      userId: auth.userId,
      toolName: name.slice(0, 200),
      args,
    });

    return NextResponse.json({
      ok: result.ok,
      message: result.message,
      data: result.data,
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "Tool could not be run." },
      { status: 500 }
    );
  }
}
