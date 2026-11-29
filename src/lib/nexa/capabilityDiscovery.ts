/**
 * Dynamic capability discovery for Nexa.
 * Never loads all ~2048 apps + tools into model context.
 * Searches Composio toolkit/tool metadata on demand.
 */

import { composioConfigured, composioFetch } from "@/lib/composio/client";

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

/** Rank toolkit rows by simple keyword overlap with the query. */
export function rankByQuery<T extends { name: string; description?: string; slug?: string }>(
  items: T[],
  query: string,
  limit = 8
): T[] {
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
    }
    return { item, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.item);
}

/** Search apps by intent keywords (server-side, paginated search). */
export async function discoverAppsForIntent(
  query: string,
  connectedSlugs: string[] = []
): Promise<DiscoveredApp[]> {
  if (!composioConfigured()) return [];
  const q = query.trim();
  if (!q) return [];

  const connected = new Set(connectedSlugs.map((s) => s.toLowerCase()));

  const res = await composioFetch(
    `/toolkits?limit=50&search=${encodeURIComponent(q.slice(0, 80))}`
  );
  const items = extractItems(res.data);
  const mapped = items
    .map((t: any) => {
      const slug = String(t.slug || t.key || t.name || "")
        .toLowerCase()
        .replace(/\s+/g, "");
      if (!slug) return null;
      return {
        slug,
        name: String(t.name || t.displayName || slug),
        description: String(t.description || t.meta?.description || ""),
        connected: connected.has(slug),
      } as DiscoveredApp;
    })
    .filter(Boolean) as DiscoveredApp[];

  return rankByQuery(mapped, q, 8);
}

/** Fetch tool schemas for one toolkit only (never global dump). */
export async function discoverToolsForToolkit(
  toolkit: string,
  query?: string
): Promise<DiscoveredTool[]> {
  if (!composioConfigured()) return [];
  const tk = toolkit.toLowerCase().trim();
  if (!tk) return [];

  const paths = [
    `/tools?toolkit_slug=${encodeURIComponent(tk)}&limit=40`,
    `/tools?toolkit=${encodeURIComponent(tk)}&limit=40`,
    `/toolkits/${encodeURIComponent(tk)}/tools?limit=40`,
  ];

  let items: any[] = [];
  for (const path of paths) {
    const res = await composioFetch(path);
    if (res.ok) {
      items = extractItems(res.data);
      if (items.length) break;
    }
  }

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

/** Infer likely toolkits from free text without loading the full catalogue. */
export function inferToolkitHints(text: string): string[] {
  const t = text.toLowerCase();
  const hints: string[] = [];
  const rules: [RegExp, string][] = [
    [/\bgmail\b|\binbox\b|\bemail\b/, "gmail"],
    [/\boutlook\b/, "outlook"],
    [/\bslack\b/, "slack"],
    [/\bnotion\b/, "notion"],
    [/\bgithub\b|\brepos?\b/, "github"],
    [/\bcalendar\b|\bmeeting\b/, "googlecalendar"],
    [/\bdrive\b|\bfiles?\b/, "googledrive"],
    [/\bsheets?\b|\bspreadsheet\b/, "googlesheets"],
    [/\blinear\b/, "linear"],
    [/\basana\b/, "asana"],
    [/\btrello\b/, "trello"],
    [/\bjira\b/, "jira"],
    [/\bcrm\b|\bhubspot\b|\bleads?\b/, "hubspot"],
  ];
  for (const [re, slug] of rules) {
    if (re.test(t) && !hints.includes(slug)) hints.push(slug);
  }
  return hints;
}
