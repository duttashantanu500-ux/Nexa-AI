import { NextRequest, NextResponse } from "next/server";
import { approveMcpTools } from "@/lib/connectors/mcpAuth";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
import { readBoundedJsonObject } from "@/lib/readBoundedJson";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;

    const parsed = await readBoundedJsonObject(req, 16 * 1024);
    if (!parsed.ok) return NextResponse.json({ ok: false, message: parsed.message }, { status: parsed.status });
    const body = parsed.body;
    const mismatch = assertUserIdMatch(
      auth.userId,
      typeof body.userId === "string" ? body.userId : undefined
    );
    if (mismatch) return mismatch;

    if (Array.isArray(body.tools) && body.tools.length > 100) {
      return NextResponse.json({ ok: false, message: "Choose up to 100 tools." }, { status: 413 });
    }
    const tools = Array.isArray(body.tools)
      ? body.tools.filter((tool): tool is string => typeof tool === "string")
          .map((tool) => tool.trim().slice(0, 200)).filter(Boolean)
      : [];

    const result = await approveMcpTools(auth.userId, tools);
    if (!result.ok) {
      return NextResponse.json({ ok: false, message: result.message });
    }

    return NextResponse.json({
      ok: true,
      message:
        tools.length === 0
          ? "No tools approved. Your AI employees will not use this MCP server."
          : `${tools.length} tool${tools.length === 1 ? "" : "s"} approved for your AI employees.`,
      approvedTools: tools,
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "Could not save tool approvals." },
      { status: 500 }
    );
  }
}
