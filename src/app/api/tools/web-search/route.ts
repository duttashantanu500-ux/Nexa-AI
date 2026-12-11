import { NextRequest, NextResponse } from "next/server";
import { webSearch } from "@/lib/tools/webSearch";
import { requireAuthUser } from "@/lib/apiAuth";

/** Direct tool endpoint — returns real search results only */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const maxBodyBytes = 8 * 1024;
    if (Number(req.headers.get("content-length") || 0) > maxBodyBytes) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > maxBodyBytes) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    let body: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    if (!body) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    const query = typeof body.query === "string" ? body.query.trim().slice(0, 500) : "";
    const requestedResults = Number(body.maxResults);
    const maxResults = Number.isFinite(requestedResults)
      ? Math.max(1, Math.min(Math.floor(requestedResults), 20))
      : 10;
    if (!query) {
      return NextResponse.json({ ok: false, error: "query required" }, { status: 400 });
    }
    const result = await webSearch(query, maxResults);
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, tool: "web_search", error: err?.message || "failed" },
      { status: 500 }
    );
  }
}
