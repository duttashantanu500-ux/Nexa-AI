import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser, isSafeOutboundUrl } from "@/lib/apiAuth";

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const { url } = await req.json();

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "URL is required" }, { status: 400 });
    }

    const safe = isSafeOutboundUrl(url);
    if (!safe.ok) return NextResponse.json({ error: safe.message }, { status: 400 });
    const parsed = new URL(safe.url);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: {
        "User-Agent": "NexaBot/1.0 (Business Analysis)",
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "manual",
    });

    clearTimeout(timeout);

    if (res.status >= 300 && res.status < 400) {
      return NextResponse.json({ error: "This address redirects. Enter the destination address directly." }, { status: 400 });
    }

    if (!res.ok) {
      return NextResponse.json(
        { error: `Failed to fetch: ${res.status}` },
        { status: 400 }
      );
    }

    const html = await res.text();

    // Very lightweight extraction (remove scripts/styles/nav noise)
    let text = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
      .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
      .replace(/<header[\s\S]*?<\/header>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    // Limit size
    if (text.length > 14000) {
      text = text.slice(0, 14000) + "…";
    }

    return NextResponse.json({
      url: parsed.toString(),
      content: text,
      length: text.length,
    });
  } catch (err: any) {
    console.error("Website fetch error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to fetch website" },
      { status: 500 }
    );
  }
}
