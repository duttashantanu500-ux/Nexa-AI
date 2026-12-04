import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser, isSafeOutboundUrl } from "@/lib/apiAuth";
export const runtime = "nodejs";
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    if (typeof body.url !== "string" || !body.url.trim()) {
      return NextResponse.json({ error: "URL is required" }, { status: 400 });
    }
    let parsed: URL;
    try { parsed = new URL(body.url); }
    catch { return NextResponse.json({ error: "Enter a valid website address." }, { status: 400 }); }
    const safe = isSafeOutboundUrl(parsed.toString());
    if (!safe.ok) return NextResponse.json({ error: safe.message }, { status: 400 });
    const response = await fetch(safe.url, {
      signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": "NexaBot/1.0", Accept: "text/html,application/xhtml+xml" },
      redirect: "error",
    });
    if (!response.ok) return NextResponse.json({ error: "Could not read that website." }, { status: 400 });
    const html = (await response.text()).slice(0, 1_000_000);
    const content = html
      .replace(/<script[\\s\\S]*?<\\/script>/gi, " ")
      .replace(/<style[\\s\\S]*?<\\/style>/gi, " ")
      .replace(/<nav[\\s\\S]*?<\\/nav>/gi, " ")
      .replace(/<footer[\\s\\S]*?<\\/footer>/gi, " ")
      .replace(/<header[\\s\\S]*?<\\/header>/gi, " ")
      .replace(/<[^>]+>/g, " ").replace(/\\s+/g, " ").trim().slice(0, 14000);
    return NextResponse.json({ url: safe.url, content, length: content.length });
  } catch {
    return NextResponse.json({ error: "Could not read that website. Check the address and try again." }, { status: 400 });
  }
}
