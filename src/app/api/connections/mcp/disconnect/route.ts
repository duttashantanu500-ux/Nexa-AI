import { NextRequest, NextResponse } from "next/server";
import { removeMcpConnection } from "@/lib/connectors/mcpAuth";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";
export const runtime = "nodejs";
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const mismatch = assertUserIdMatch(auth.userId, typeof body.userId === "string" ? body.userId : undefined);
  if (mismatch) return mismatch;
  try {
    await removeMcpConnection(auth.userId);
    return NextResponse.json({ ok: true, message: "Disconnected." });
  } catch {
    return NextResponse.json({ ok: false, message: "Could not disconnect." }, { status: 500 });
  }
}
