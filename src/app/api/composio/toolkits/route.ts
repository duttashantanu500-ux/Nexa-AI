import { NextRequest, NextResponse } from "next/server";
import { composioConfigured, composioApiKey } from "@/lib/composio/client";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ToolkitRow = {
  slug: string;
  name: string;
  logo: string;
  description: string;
  categories: string[];
};

let cache: { at: number; items: ToolkitRow[] } | null = null;
const CACHE_MS = 10 * 60 * 1000;

function mapItem(t: any): ToolkitRow | null {
  const slug = String(
    t.slug || t.key || t.appKey || t.toolkit_slug || t.appName || t.name || ""
  )
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  if (!slug) return null;

  const name = String(
    t.name || t.displayName || t.display_name || t.appName || slug
  );

  const logo = String(
    t.logo ||
      t.meta?.logo ||
      t.meta?.app_url_logo ||
      t.icon ||
      t.image ||
      `https://logos.composio.dev/api/${encodeURIComponent(slug)}`
  );

  const description = String(
    t.description || t.meta?.description || t.shortDescription || ""
  );

  const categories = Array.isArray(t.categories)
    ? t.categories.map((c: any) => String(c?.name || c)).filter(Boolean)
    : Array.isArray(t.meta?.categories)
      ? t.meta.categories.map((c: any) => String(c?.name || c)).filter(Boolean)
      : [];

  return { slug, name, logo, description, categories };
}

function extractItems(raw: any): any[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  for (const k of ["items", "data", "toolkits", "apps", "results", "records"]) {
    if (Array.isArray(raw[k])) return raw[k];
  }
  if (raw.data && Array.isArray(raw.data.items)) return raw.data.items;
  if (raw.toolkits && Array.isArray(raw.toolkits.items))
    return raw.toolkits.items;
  return [];
}

function nextCursor(raw: any): string | null {
  if (!raw || typeof raw !== "object") return null;
  const c =
    raw.next_cursor ||
    raw.nextCursor ||
    raw.cursor?.next ||
    raw.pagination?.next_cursor ||
    raw.pagination?.nextCursor ||
    raw.next_page_cursor ||
    null;
  return c ? String(c) : null;
}

function dedupeMap(items: any[]): ToolkitRow[] {
  const out: ToolkitRow[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const row = mapItem(raw);
    if (!row || seen.has(row.slug)) continue;
    seen.add(row.slug);
    out.push(row);
  }
  return out;
}

async function fetchPageRest(
  key: string,
  limit: number,
  cursor?: string | null,
  search?: string
): Promise<{ items: any[]; cursor: string | null; httpStatus: number }> {
  const bases = [
    "https://backend.composio.dev/api/v3.1/toolkits",
    "https://backend.composio.dev/api/v3/toolkits",
  ];

  for (const base of bases) {
    const url = new URL(base);
    url.searchParams.set("limit", String(Math.min(1000, Math.max(1, limit))));
    if (cursor) url.searchParams.set("cursor", cursor);
    if (search) url.searchParams.set("search", search);

    try {
      const res = await fetch(url.toString(), {
        headers: {
          "x-api-key": key,
          Accept: "application/json",
        },
        cache: "no-store",
      });
      if (!res.ok) {
        // The provider may expose only one API version for a given account.
        // Try the next supported base on route-version misses, but preserve
        // auth/rate-limit/server errors rather than masking them with a fallback.
        if (res.status === 404 || res.status === 405) continue;
        return { items: [], cursor: null, httpStatus: res.status };
      }
      const raw = await res.json().catch(() => null);
      return {
        items: extractItems(raw),
        cursor: nextCursor(raw),
        httpStatus: res.status,
      };
    } catch {
      /* next */
    }
  }

  return { items: [], cursor: null, httpStatus: 0 };
}

async function loadViaRest(
  key: string
): Promise<{ items: ToolkitRow[]; authFailed: boolean; incomplete: boolean }> {
  const all: any[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | null = null;
  let authFailed = false;
  let incomplete = false;

  // Follow the provider cursor until exhaustion. The high safety ceiling prevents
  // runaway pagination without silently presenting a partial catalogue as complete.
  const MAX_PAGES = 50;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await fetchPageRest(key, 1000, cursor);
    if (page.httpStatus === 401 || page.httpStatus === 403) {
      authFailed = true;
      break;
    }
    if (page.httpStatus < 200 || page.httpStatus >= 300) {
      incomplete = true;
      break;
    }
    all.push(...page.items);
    if (!page.cursor) break;
    if (page.items.length === 0 || seenCursors.has(page.cursor)) {
      incomplete = true;
      break;
    }
    seenCursors.add(page.cursor);
    cursor = page.cursor;
    if (i === MAX_PAGES - 1) incomplete = true;
  }
  return { items: dedupeMap(all), authFailed, incomplete };
}

/** GET — full app catalogue for Connections. */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return NextResponse.json(
      { ok: false, error: "Please sign in to view available app connections.", toolkits: [] },
      { status: 401, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  if (!composioConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "App connections aren’t available right now. Please try again later.",
        toolkits: [],
      },
      { status: 503 }
    );
  }

  const key = composioApiKey();
  if (!key) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "App connections aren’t available right now. Please try again later.",
        toolkits: [],
      },
      { status: 503 }
    );
  }

  try {
    const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
    const limitParam = parseInt(
      req.nextUrl.searchParams.get("limit") || "2000",
      10
    );
    const limit = Math.min(
      2500,
      Math.max(1, Number.isFinite(limitParam) ? limitParam : 2000)
    );

    if (cache && Date.now() - cache.at < CACHE_MS && !q) {
      return NextResponse.json({
        ok: true,
        toolkits: cache.items.slice(0, limit),
        total: cache.items.length,
        nextCursor: null,
      });
    }

    const loaded = await loadViaRest(key);

    if (loaded.authFailed) {
      return NextResponse.json(
        {
          ok: false,
          toolkits: [],
          total: 0,
          error:
            "App connections couldn’t be authorized. Update the server key and redeploy.",
        },
        { status: 401 }
      );
    }

    if (loaded.incomplete) {
      return NextResponse.json(
        {
          ok: false,
          toolkits: [],
          total: 0,
          error: "The app catalogue could not be fully loaded. Please retry.",
        },
        { status: 502, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    let toolkits = loaded.items;

    if (q) {
      const remote = await fetchPageRest(key, 1000, null, q);
      const seen = new Set(toolkits.map((t) => t.slug));
      for (const row of dedupeMap(remote.items)) {
        if (!seen.has(row.slug)) {
          seen.add(row.slug);
          toolkits.push(row);
        }
      }
      toolkits = toolkits.filter(
        (t) =>
          t.slug.includes(q) ||
          t.name.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.categories.some((c) => c.toLowerCase().includes(q))
      );
    } else if (toolkits.length > 0) {
      cache = { at: Date.now(), items: toolkits };
    }

    return NextResponse.json({
      ok: true,
      toolkits: toolkits.slice(0, limit),
      total: toolkits.length,
      nextCursor: null,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: "Could not load apps. Please try again.",
        toolkits: [],
      },
      { status: 500 }
    );
  }
}
