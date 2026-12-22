/**
 * Build an execution plan for a natural-language work request.
 * Prefers connected apps + safe read tools; never invents success.
 */

import { discoverToolsForToolkit, type DiscoveredTool } from "@/lib/nexa/capabilityDiscovery";
import { getReadFallback, getWriteFallback } from "@/lib/nexa/toolkitFallbacks";

export type PlanStep = {
  id: string;
  title: string;
  toolkit: string;
  toolSlug?: string;
  args?: Record<string, unknown>;
  requiresConnection: boolean;
  requiresApproval: boolean;
  readOnly: boolean;
  dependsOn: string[];
  status: "pending" | "running" | "done" | "failed";
};

export type ExecutionPlan = {
  objective: string;
  steps: PlanStep[];
  missingApps: string[];
  canRunDirectly: boolean;
};

function isReadIntent(text: string): boolean {
  return /\b(check|list|show|get|fetch|read|search|find|summarize|review|scan)\b/i.test(
    text
  );
}

function isWriteIntent(text: string): boolean {
  return /\b(send|post|create|write|publish|update|delete|compose|reply|schedule)\b/i.test(
    text
  );
}

function scoreTool(tool: DiscoveredTool, toolkit: string, text: string): number {
  const blob = `${tool.slug} ${tool.name} ${tool.description}`.toLowerCase();
  let score = 0;

  if (
    /cse|identity|admin|revoke|permission|profile|assistant|settings|label|draft|watch|batch/i.test(
      blob
    )
  ) {
    score -= 40;
  }

  if (
    /fetch_emails|list_messages|list_channels|list_repos|list_events|list_files|list_bases|list_tasks|list_issues|list_products|list_contacts/i.test(
      blob
    )
  )
    score += 30;
  if (/list|fetch|search|read|get_/i.test(blob)) score += 3;

  // Prefer inbox list tools over single-message fetch when the user did not
  // provide a message id (common "check my email" / "latest emails" asks).
  if (
    /by_message_id|message_by_id|get_message_by|fetch_message_by/i.test(blob) &&
    !/\b(message[_ ]?id|mid)[=:\s]/i.test(text)
  ) {
    score -= 50;
  }
  if (/fetch_emails/i.test(blob)) score += 15;

  const t = text.toLowerCase();
  if (toolkit === "gmail" || toolkit === "outlook") {
    if (/inbox|email|mail|unread|check|latest/i.test(t) && /email|mail|message|fetch/i.test(blob))
      score += 12;
  }
  if (toolkit === "slack" && /channel|list|slack/i.test(t) && /channel/i.test(blob))
    score += 12;
  if (toolkit === "airtable" && /base|table|crm/i.test(t) && /base|table|list/i.test(blob))
    score += 12;

  return score;
}

function scoreWriteTool(tool: DiscoveredTool, text: string): number {
  const blob = `${tool.slug} ${tool.name}`.toLowerCase();
  let score = 0;
  if (/send|create|post|publish|write|compose/i.test(blob)) score += 20;
  if (/delete|revoke|admin/i.test(blob)) score -= 10;
  if (/list|fetch|get|search|read/i.test(blob)) score -= 30;
  const t = text.toLowerCase();
  if (/send|email|mail/.test(t) && /send|email|mail/.test(blob)) score += 10;
  if (/post|slack|message/.test(t) && /send|message|post/.test(blob)) score += 10;
  if (/create|page|notion/.test(t) && /create|page/.test(blob)) score += 10;
  if (/airtable|crm|base|record|row/.test(t) && /create.*record|record.*create|create.*row|row.*create/.test(blob)) score += 35;
  if (/airtable|crm|base|table/.test(t) && /create.*base|create.*table/.test(blob)) score += 5;
  return score;
}

function pickReadTool(
  toolkit: string,
  tools: DiscoveredTool[],
  text: string
): DiscoveredTool | null {
  const tk = toolkit.toLowerCase();
  const fb = getReadFallback(tk);
  const fallback: DiscoveredTool | null = fb
    ? { slug: fb.slug, name: fb.name, description: fb.name, toolkit: fb.toolkit }
    : null;

  if (tools.length) {
    const ranked = [...tools].sort(
      (a, b) => scoreTool(b, tk, text) - scoreTool(a, tk, text)
    );
    const best = ranked[0];
    const score = best ? scoreTool(best, tk, text) : -999;
    if (best && score >= 15) return best;
    if (best && score >= 0) return best;
  }

  if (fallback) return fallback;

  return {
    slug: guessGenericReadSlug(tk),
    name: `List ${tk}`,
    description: "Generic list",
    toolkit: tk,
  };
}

function pickWriteTool(
  toolkit: string,
  tools: DiscoveredTool[],
  text: string
): DiscoveredTool | null {
  const tk = toolkit.toLowerCase();
  const fb = getWriteFallback(tk);
  const fallback: DiscoveredTool | null = fb
    ? { slug: fb.slug, name: fb.name, description: fb.name, toolkit: fb.toolkit }
    : null;
  if (tools.length) {
    const ranked = [...tools].sort((a, b) => scoreWriteTool(b, text) - scoreWriteTool(a, text));
    const best = ranked[0];
    if (best && scoreWriteTool(best, text) >= 10) return best;
  }
  return fallback;
}

function guessGenericReadSlug(toolkit: string): string {
  const t = toolkit.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return `${t}_LIST_ITEMS`;
}

function extractEmails(text: string): string[] {
  return Array.from(new Set((text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map((e) => e.toLowerCase())));
}

function extractChannelHint(text: string): string | null {
  const m = text.match(/#([a-z0-9_-]{2,80})/i);
  return m ? m[1] : null;
}

function extractMessageBody(text: string): string | null {
  const m = text.match(/(?:say|message|text|body)\s*[:=]\s*["']?([\s\S]{3,400})["']?$/i);
  return m ? m[1].trim() : null;
}

function buildWriteArgs(toolkit: string, text: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const emails = extractEmails(text);
  const channel = extractChannelHint(text);
  const body = extractMessageBody(text);
  if (emails[0]) {
    args.recipient_email = emails[0];
    args.to = emails[0];
  }
  if (channel) {
    args.channel = channel.startsWith("#") ? channel : `#${channel}`;
    args.channel_id = channel;
  }
  if (body) {
    args.text = body;
    args.message = body;
    args.content = body;
    args.body = body;
  }
  if (/subject\s*[:=]\s*([^\n]+)/i.test(text)) {
    args.subject = text.match(/subject\s*[:=]\s*([^\n]+)/i)?.[1]?.trim();
  }
  return args;
}

export async function buildExecutionPlan(params: {
  text: string;
  connectedSlugs: string[];
}): Promise<ExecutionPlan> {
  const text = String(params.text || "").trim();
  const connected = new Set(
    (params.connectedSlugs || []).map((s) => String(s).toLowerCase().trim()).filter(Boolean)
  );

  const hints: string[] = [];
  const lower = text.toLowerCase();
  const hintMap: [RegExp, string][] = [
    [/\bgmail\b|\binbox\b|\bemail\b|\bmail\b/, "gmail"],
    [/\bslack\b/, "slack"],
    [/\bnotion\b/, "notion"],
    [/\bgithub\b/, "github"],
    [/\bdrive\b|\bgoogle drive\b/, "googledrive"],
    [/\bcalendar\b|\bgoogle calendar\b/, "googlecalendar"],
    [/\bsheets?\b/, "googlesheets"],
    [/\bdocs?\b/, "googledocs"],
    [/\bhubspot\b/, "hubspot"],
    [/\bsalesforce\b/, "salesforce"],
    [/\bpipedrive\b/, "pipedrive"],
    [/\bairtable\b/, "airtable"],
    [/\basana\b/, "asana"],
    [/\btrello\b/, "trello"],
    [/\bjira\b/, "jira"],
    [/\blinear\b/, "linear"],
    [/\bdiscord\b/, "discord"],
    [/\boutlook\b/, "outlook"],
    [/\bzoom\b/, "zoom"],
  ];
  for (const [re, slug] of hintMap) {
    if (re.test(lower)) hints.push(slug);
  }

  let apps = hints.map((slug) => ({
    slug,
    name: slug,
    description: "",
    connected: connected.has(slug),
  }));

  // When no hard-coded hint matches, keep live catalogue results so unfamiliar
  // Composio toolkits can be offered as connectable apps instead of being discarded.
  apps = (hints.length
    ? apps.filter((a) => connected.has(a.slug) || hints.includes(a.slug))
    : apps
  ).slice(0, 4);

  if (!apps.length && connected.size && isReadIntent(text)) {
    const first = Array.from(connected)[0];
    apps = [{ slug: first, name: first, description: "", connected: true }];
  }

  const missingApps = apps
    .filter((a) => !connected.has(a.slug))
    .map((a) => a.slug);

  const write = isWriteIntent(text);
  const read = isReadIntent(text) || !write;

  const steps: PlanStep[] = [];
  let i = 0;

  for (const app of apps) {
    if (!connected.has(app.slug)) {
      steps.push({
        id: `step_${++i}`,
        title: `Connect ${app.name || app.slug}`,
        toolkit: app.slug,
        requiresConnection: true,
        requiresApproval: false,
        readOnly: true,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    let tools: DiscoveredTool[] = [];
    try {
      tools = await discoverToolsForToolkit(app.slug, text);
    } catch {
      tools = [];
    }

    if (read && !write) {
      const tool = pickReadTool(app.slug, tools, text);
      const defaultArgs =
        tool?.slug === "GMAIL_FETCH_EMAILS"
          ? { max_results: 10 }
          : tool?.slug === "NOTION_SEARCH"
            ? { query: "" }
            : {};
      steps.push({
        id: `step_${++i}`,
        title: tool
          ? `${tool.name}`
          : `Read from ${app.name || app.slug}`,
        toolkit: app.slug,
        toolSlug: tool?.slug,
        args: defaultArgs,
        requiresConnection: true,
        requiresApproval: false,
        readOnly: true,
        dependsOn: [],
        status: "pending",
      });
    }

    if (write) {
      const tool = pickWriteTool(app.slug, tools, text);
      const args = buildWriteArgs(app.slug, text);
      const explicit = Boolean(
        extractEmails(text).length ||
          extractChannelHint(text) ||
          extractMessageBody(text) ||
          /airtable|crm|base/i.test(text)
      );
      steps.push({
        id: `step_${++i}`,
        title: tool
          ? `${tool.name}`
          : `Write to ${app.name || app.slug}`,
        toolkit: app.slug,
        toolSlug: tool?.slug,
        args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      if (!explicit) {
        /* keep approval required */
      }
    }
  }

  // Multi-app research-ish fallback
  if (
    !steps.length &&
    connected.size &&
    isReadIntent(text) &&
    !/\b(airtable|hubspot|salesforce|notion|slack|gmail)\b/i.test(text)
  ) {
    const sequence = ["gmail", "hubspot", "slack"].filter((s) => connected.has(s)).slice(0, 2);
    for (const slug of sequence) {
      steps.push({
        id: `step_${++i}`,
        title: `Read from ${slug}`,
        toolkit: slug,
        toolSlug: getReadFallback(slug)?.slug,
        args: {},
        requiresConnection: true,
        requiresApproval: false,
        readOnly: slug === "gmail",
        dependsOn: [],
        status: "pending",
      });
    }
  }

  const canRunDirectly =
    steps.length > 0 &&
    missingApps.length === 0 &&
    steps.every(
      (s) => s.toolSlug && connected.has(s.toolkit)
    );

  // Normalize titles when tool missing
  for (const s of steps) {
    if (!s.title) {
      s.title = s.toolSlug
        ? s.toolSlug
        : !s.toolSlug && s.requiresConnection
          ? `Connect ${s.toolkit}`
          : `Work on ${s.toolkit}`;
    }
  }

  let objective = text.slice(0, 240) || "Complete the requested work";
  if (missingApps.length) {
    objective = `${objective} (connect: ${missingApps.join(", ")})`;
  } else if (planHasWrite(steps)) {
    objective = `${objective} (writes need approval)`;
  }

  return {
    objective,
    steps,
    missingApps,
    canRunDirectly,
  };
}

function planHasWrite(steps: PlanStep[]): boolean {
  return steps.some((s) => s.toolSlug && !s.readOnly);
}
