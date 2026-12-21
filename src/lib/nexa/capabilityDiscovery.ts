/**
 * Dynamic capability discovery for Nexa.
 * Never loads all ~2000 apps + tools into model context.
 * Searches toolkit/tool metadata on demand across the full catalogue.
 */

import { composioConfigured, composioFetch } from "@/lib/composio/client";
import { getLaunchIntegration } from "@/lib/composio/launchIntegrations";

export type DiscoveredApp = {
  slug: string;
  name: string;
  description: string;
  connected: boolean;
};

export type DiscoveredTool = {
  slug: string;
  name: string;
  description: string;
  toolkit: string;
  parameters?: Record<string, unknown>;
};

function extractItems(data: any): any[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  for (const k of ["items", "data", "tools", "toolkits", "results"]) {
    if (Array.isArray(data[k])) return data[k];
  }
  if (data.data && Array.isArray(data.data.items)) return data.data.items;
  return [];
}

/** Read a bounded number of Composio cursor pages; never assume the first page is the full catalogue. */
async function fetchCatalogItems(path: string, maxPages = 4): Promise<any[]> {
  const all: any[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const separator = path.includes("?") ? "&" : "?";
    const url = cursor
      ? `${path}${separator}cursor=${encodeURIComponent(cursor)}`
      : path;
    const res = await composioFetch(url);
    if (!res.ok) break;
    for (const item of extractItems(res.data)) {
      const key = String(item.slug || item.key || item.name || "");
      if (!key || !seen.has(key)) {
        if (key) seen.add(key);
        all.push(item);
      }
    }
    const next = res.data?.next_cursor || res.data?.nextCursor || res.data?.pagination?.next_cursor;
    if (!next || !extractItems(res.data).length) break;
    cursor = String(next);
  }
  return all;
}

/** Rank toolkit rows by simple keyword overlap with the query. */
export function rankByQuery<
  T extends { name: string; description?: string; slug?: string }
>(items: T[], query: string, limit = 8): T[] {
  const q = query.toLowerCase().trim();
  if (!q) return items.slice(0, limit);
  const terms = q.split(/\s+/).filter((t) => t.length > 1);
  const scored = items.map((item) => {
    const blob = `${item.slug || ""} ${item.name} ${item.description || ""}`.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (blob.includes(t)) score += 2;
      if ((item.slug || "").includes(t)) score += 3;
      if (item.name.toLowerCase().startsWith(t)) score += 2;
      if ((item.slug || "") === t) score += 10;
      if (item.name.toLowerCase() === t) score += 8;
    }
    return { item, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.item);
}

/** Search apps by intent keywords (server-side). */
export async function discoverAppsForIntent(
  query: string,
  connectedSlugs: string[] = []
): Promise<DiscoveredApp[]> {
  if (!composioConfigured()) return [];
  const q = query.trim();
  if (!q) return [];

  const connected = new Set(connectedSlugs.map((s) => s.toLowerCase()));

  const tokens = extractAppCandidates(q);
  const searches = Array.from(new Set([q.slice(0, 80), ...tokens])).slice(0, 6);

  const bySlug = new Map<string, DiscoveredApp>();

  for (const search of searches) {
    const items = await fetchCatalogItems(
      `/toolkits?limit=1000&search=${encodeURIComponent(search)}`,
      3
    );
    for (const t of items) {
      const slug = String(t.slug || t.key || t.name || "")
        .toLowerCase()
        .replace(/\s+/g, "");
      const launchItem = getLaunchIntegration(slug);
      if (!slug || !launchItem || bySlug.has(slug)) continue;
      bySlug.set(slug, {
        slug,
        name: launchItem.name,
        description: String(t.description || t.meta?.description || ""),
        connected: connected.has(slug),
      });
    }
  }

  const mapped = Array.from(bySlug.values());
  return rankByQuery(mapped, q, 12);
}

/**
 * Resolve one best toolkit for a free-text mention.
 * Uses hard hints first, then live catalogue search — covers 2000+ apps.
 */
export async function resolveToolkitFromText(
  text: string,
  connectedSlugs: string[] = []
): Promise<DiscoveredApp | null> {
  const hints = inferToolkitHints(text);
  const connected = new Set(connectedSlugs.map((s) => s.toLowerCase()));

  if (hints.length === 1) {
    const slug = hints[0];
    const launchItem = getLaunchIntegration(slug);
    if (!launchItem) return null;
    return {
      slug,
      name: launchItem.name,
      description: "",
      connected: connected.has(slug),
    };
  }

  const found = await discoverAppsForIntent(text, connectedSlugs);
  if (!found.length) return null;

  const connectedHit = found.find((f) => f.connected);
  if (connectedHit) return connectedHit;
  return found[0];
}

/** Fetch tool schemas for one toolkit only (never global dump). */
export async function discoverToolsForToolkit(
  toolkit: string,
  query?: string
): Promise<DiscoveredTool[]> {
  if (!composioConfigured()) return [];
  const tk = toolkit.toLowerCase().trim();
  if (!tk) return [];

  const base = `/tools?toolkit_slug=${encodeURIComponent(tk)}&limit=1000&toolkit_versions=latest`;
  let items = query
    ? await fetchCatalogItems(`${base}&query=${encodeURIComponent(query)}`, 4)
    : [];
  // Some Composio search terms are too specific; fall back to the toolkit's full catalogue.
  if (!items.length) items = await fetchCatalogItems(base, 4);

  const tools: DiscoveredTool[] = items
    .map((t: any) => {
      const slug = String(t.slug || t.name || t.tool_slug || "");
      if (!slug) return null;
      return {
        slug,
        name: String(t.displayName || t.display_name || t.name || slug),
        description: String(t.description || ""),
        toolkit: tk,
        parameters:
          t.input_parameters ||
          t.parameters ||
          t.schema ||
          t.input ||
          undefined,
      } as DiscoveredTool;
    })
    .filter(Boolean) as DiscoveredTool[];

  if (query) return rankByQuery(tools, query, 12);
  return tools.slice(0, 12);
}

/** Pull likely product tokens from user text for catalogue search. */
export function extractAppCandidates(text: string): string[] {
  const t = (text || "").toLowerCase();
  const stop = new Set(
    "check list show get fetch read search find open connect link my the a an to for with from then and or of on in is are can you please help app apps account accounts employee team activity".split(
      " "
    )
  );
  const words = t.match(/[a-z][a-z0-9+.#-]{2,}/g) || [];
  const out: string[] = [];
  for (const w of words) {
    if (stop.has(w)) continue;
    if (w.length < 3) continue;
    out.push(w);
  }
  const multi = [
    "google drive",
    "google calendar",
    "google sheets",
    "google docs",
    "ms teams",
    "microsoft teams",
    "sales force",
  ];
  for (const m of multi) {
    if (t.includes(m)) out.unshift(m.replace(/\s+/g, ""));
  }
  return out.slice(0, 8);
}

/** Fast local hints — does not limit the product to these apps. */
export function inferToolkitHints(text: string): string[] {
  const t = text.toLowerCase();
  const hints: string[] = [];
  const rules: [RegExp, string][] = [
    [/\bgmail\b|\binbox\b(?!.*outlook)|\bunread (mail|email)/, "gmail"],
    [/\boutlook\b/, "outlook"],
    [/\bslack\b/, "slack"],
    [/\bnotion\b/, "notion"],
    [/\bgithub\b|\brepos?\b/, "github"],
    [/\bgoogle calendar\b|\bmy calendar\b/, "googlecalendar"],
    [/\bgoogle drive\b|\bgdrive\b/, "googledrive"],
    [/\bgoogle sheets?\b|\bspreadsheet\b/, "googlesheets"],
    [/\bgoogle docs?\b/, "googledocs"],
    [/\blinear\b/, "linear"],
    [/\basana\b/, "asana"],
    [/\btrello\b/, "trello"],
    [/\bjira\b/, "jira"],
    [/\bhubspot\b/, "hubspot"],
    [/\bsalesforce\b/, "salesforce"],
    [/\bshopify\b/, "shopify"],
    [/\bairtable\b/, "airtable"],
    [/\bstripe\b/, "stripe"],
    [/\bzendesk\b/, "zendesk"],
    [/\bintercom\b/, "intercom"],
    [/\bdiscord\b/, "discord"],
    [/\blinkedin\b/, "linkedin"],
    [/\btwitter\b|\btweet\b/, "twitter"],
    [/\byoutube\b/, "youtube"],
    [/\bdropbox\b/, "dropbox"],
    [/\bfigma\b/, "figma"],
    [/\bclickup\b/, "clickup"],
    [/\bmonday\b/, "monday"],
    [/\bbuffer\b/, "buffer"],
    [/\bmailchimp\b/, "mailchimp"],
    [/\btypeform\b/, "typeform"],
    [/\bcoda\b/, "coda"],
    [/\bbasecamp\b/, "basecamp"],
    [/\btodoist\b/, "todoist"],
    [/\bevernote\b/, "evernote"],
    [/\bbox\b/, "box"],
    [/\bzoom\b/, "zoom"],
    [/\bteams\b|\bmicrosoft teams\b/, "microsoftteams"],
    [/\bemail\b|\bmails?\b/, "gmail"],
  ];
  for (const [re, slug] of rules) {
    if (re.test(t) && !hints.includes(slug)) hints.push(slug);
  }
  return hints;
}
