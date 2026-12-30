import { NextRequest, NextResponse } from "next/server";
import { executeApprovedMcpTool } from "@/lib/connectors/mcpAuth";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
import { readBoundedJsonObject } from "@/lib/readBoundedJson";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;

    const parsed = await readBoundedJsonObject(req, 64 * 1024);
    if (!parsed.ok) return NextResponse.json({ ok: false, message: parsed.message }, { status: parsed.status });
    const body = parsed.body;
    const mismatch = assertUserIdMatch(
      auth.userId,
      typeof body.userId === "string" ? body.userId : undefined
    );
    if (mismatch) return mismatch;

    const toolName = typeof body.toolName === "string" ? body.toolName.trim()
      : typeof body.actionId === "string" ? body.actionId.trim() : "";
    const rawArgs = body.args ?? body.input;
    if (rawArgs != null && (typeof rawArgs !== "object" || Array.isArray(rawArgs))) {
      return NextResponse.json({ ok: false, message: "Invalid tool arguments." }, { status: 400 });
    }
    const args = (rawArgs || {}) as Record<string, unknown>;

    if (!toolName) {
      return NextResponse.json(
        { ok: false, message: "Tool name is required." },
        { status: 400 }
      );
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
