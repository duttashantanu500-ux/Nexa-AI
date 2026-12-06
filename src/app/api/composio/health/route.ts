import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { composioApiKey, composioConfigured } from "@/lib/composio/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function keyKind(key: string): string {
  if (!key) return "missing";
  if (/^uak_/i.test(key)) return "user";
  if (/^org[_-]?/i.test(key)) return "organization";
  if (key.length < 16) return "too_short";
  return "project_or_unknown";
}

/** GET — connectivity probe (never returns the API key). */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return NextResponse.json(
      { ok: false, message: "Please sign in to check app connections." },
      { status: 401, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
  if (!composioConfigured()) {
    return NextResponse.json({
      ok: false,
      configured: false,
      reachable: false,
      keyKind: "missing",
      message: "App connections aren’t configured on the server yet.",
    });
  }

  const key = composioApiKey();
  const kind = keyKind(key);

  try {
    const headersList: Record<string, string>[] = [{ "x-api-key": key }];
    if (kind === "organization") headersList.push({ "x-org-api-key": key });
    if (kind === "user") headersList.unshift({ "x-user-api-key": key });

    let lastStatus = 0;
    for (const h of headersList) {
      const res = await fetch(
        "https://backend.composio.dev/api/v3/toolkits?limit=1",
        {
          headers: { ...h, Accept: "application/json" },
          cache: "no-store",
        }
      );
      lastStatus = res.status;
      const data = await res.json().catch(() => ({}));
      const items = Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.data)
          ? data.data
          : [];

      if (res.ok) {
        return NextResponse.json({
          ok: true,
          configured: true,
          reachable: true,
          keyKind: kind,
          sampleCount: items.length,
          message: "App catalogue is reachable.",
        });
      }
    }

    if (lastStatus === 401 || lastStatus === 403) {
      return NextResponse.json({
        ok: false,
        configured: true,
        reachable: false,
        httpStatus: lastStatus,
        keyKind: kind,
        message:
          "App connections are temporarily unavailable. Please try again later.",
      });
    }

    return NextResponse.json({
      ok: false,
      configured: true,
      reachable: false,
      httpStatus: lastStatus,
      keyKind: kind,
      message: "Could not reach the app catalogue right now.",
    });
  } catch {
    return NextResponse.json({
      ok: false,
      configured: true,
      reachable: false,
      keyKind: kind,
      message: "Could not reach the app catalogue right now.",
    });
  }
}
