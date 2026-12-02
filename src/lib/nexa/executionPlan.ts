/**
 * Multi-step execution planner for Nexa workforce chat.
 * Never invents tool results — only plans steps for real execution.
 * Plans never claim work already completed.
 */

import {
  discoverAppsForIntent,
  discoverToolsForToolkit,
  inferToolkitHints,
  type DiscoveredTool,
} from "./capabilityDiscovery";
import {
  extractChannelHint,
  extractEmails,
  extractMessageBody,
  extractSubject,
} from "./resolveArgs";

export type PlanStepStatus =
  | "pending"
  | "running"
  | "waiting_approval"
  | "completed"
  | "partial"
  | "failed"
  | "cancelled"
  | "skipped";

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
  status: PlanStepStatus;
  resultSummary?: string;
  error?: string;
};

export type ExecutionPlan = {
  objective: string;
  steps: PlanStep[];
  missingApps: string[];
  needsClarification?: string;
  canRunDirectly: boolean;
};

const FALLBACK_READ: Record<string, DiscoveredTool> = {
  gmail: {
    slug: "GMAIL_FETCH_EMAILS",
    name: "Fetch emails",
    description: "List recent messages",
    toolkit: "gmail",
  },
  slack: {
    slug: "SLACK_LIST_CHANNELS",
    name: "List channels",
    description: "List Slack channels",
    toolkit: "slack",
  },
  notion: {
    slug: "NOTION_SEARCH",
    name: "Search Notion",
    description: "Search pages",
    toolkit: "notion",
  },
  github: {
    slug: "GITHUB_LIST_REPOS_FOR_AUTHENTICATED_USER",
    name: "List repositories",
    description: "List repos",
    toolkit: "github",
  },
  outlook: {
    slug: "OUTLOOK_LIST_MESSAGES",
    name: "List messages",
    description: "List Outlook mail",
    toolkit: "outlook",
  },
  googlecalendar: {
    slug: "GOOGLECALENDAR_LIST_EVENTS",
    name: "List events",
    description: "List calendar events",
    toolkit: "googlecalendar",
  },
  googledrive: {
    slug: "GOOGLEDRIVE_LIST_FILES",
    name: "List files",
    description: "List Drive files",
    toolkit: "googledrive",
  },
  airtable: {
    slug: "AIRTABLE_LIST_BASES",
    name: "List bases",
    description: "List Airtable bases",
    toolkit: "airtable",
  },
};

const FALLBACK_WRITE: Record<string, DiscoveredTool> = {
  gmail: {
    slug: "GMAIL_SEND_EMAIL",
    name: "Send email",
    description: "Send an email",
    toolkit: "gmail",
  },
  slack: {
    slug: "SLACK_SEND_MESSAGE",
    name: "Send message",
    description: "Post to a channel",
    toolkit: "slack",
  },
  notion: {
    slug: "NOTION_CREATE_PAGE",
    name: "Create page",
    description: "Create a Notion page",
    toolkit: "notion",
  },
  airtable: {
    slug: "AIRTABLE_CREATE_BASE",
    name: "Create base",
    description: "Create an Airtable base",
    toolkit: "airtable",
  },
};

function isWriteIntent(text: string): boolean {
  return /\b(send|post|create|add|update|delete|remove|write|compose|publish|invite|build|setup|set\s*up)\b/i.test(
    text
  );
}

function isReadIntent(text: string): boolean {
  return /\b(check|list|show|get|fetch|read|search|find|summarize|review|scan)\b/i.test(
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

  if (/fetch_emails|list_messages|list_channels|list_repos|list_events|list_files|list_bases/i.test(blob))
    score += 30;
  if (/gmail_fetch|slack_list_channel|notion_search|github_list_repo|airtable_list/i.test(blob))
    score += 20;
  if (/list|fetch|search|read/i.test(blob)) score += 3;

  const t = text.toLowerCase();
  if (toolkit === "gmail" || toolkit === "outlook") {
    if (/inbox|email|mail|unread|check/i.test(t) && /email|mail|message|fetch/i.test(blob))
      score += 12;
  }
  if (toolkit === "slack" && /channel|list|slack/i.test(t) && /channel/i.test(blob))
    score += 12;
  if (toolkit === "github" && /repo/i.test(t) && /repo/i.test(blob)) score += 10;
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
  if (/airtable|crm|base/.test(t) && /create|base|table/.test(blob)) score += 15;
  return score;
}

function pickReadTool(
  toolkit: string,
  tools: DiscoveredTool[],
  text: string
): DiscoveredTool | null {
  const tk = toolkit.toLowerCase();
  const fallback = FALLBACK_READ[tk] || null;

  if (tools.length) {
    const ranked = [...tools].sort(
      (a, b) => scoreTool(b, tk, text) - scoreTool(a, tk, text)
    );
    const best = ranked[0];
    const score = best ? scoreTool(best, tk, text) : -999;
    if (best && score >= 20) return best;
  }

  return fallback;
}

function pickWriteTool(
  toolkit: string,
  tools: DiscoveredTool[],
  text: string
): DiscoveredTool | null {
  const tk = toolkit.toLowerCase();
  const fallback = FALLBACK_WRITE[tk] || null;
  if (tools.length) {
    const ranked = [...tools].sort(
      (a, b) => scoreWriteTool(b, text) - scoreWriteTool(a, text)
    );
    const best = ranked[0];
    if (best && scoreWriteTool(best, text) > 0) return best;
  }
  return fallback;
}

function buildWriteArgs(toolkit: string, text: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const body = extractMessageBody(text);
  const emails = extractEmails(text);
  const channel = extractChannelHint(text);
  const subject = extractSubject(text);

  if (body) {
    args.text = body;
    args.message = body;
    args.body = body;
    args.content = body;
  }
  if (emails[0]) {
    args.recipient_email = emails[0];
    args.to = emails[0];
  }
  if (channel && toolkit !== "airtable") {
    args.channel = channel;
  }
  if (subject) args.subject = subject;
  if (toolkit === "notion" && !args.title) {
    args.title = subject || text.slice(0, 60) || "Note from Nexa";
  }
  if (toolkit === "airtable") {
    delete args.channel;
    if (!args.name && !args.base_name) {
      args.name = /crm/i.test(text) ? "CRM" : subject || "Nexa base";
      args.base_name = args.name;
    }
  }
  return args;
}

/** Build a plan from user text + connected toolkits. */
export async function buildExecutionPlan(params: {
  text: string;
  connectedSlugs: string[];
}): Promise<ExecutionPlan> {
  const text = (params.text || "").trim();
  const connected = new Set(
    (params.connectedSlugs || []).map((s) => s.toLowerCase())
  );

  const hints = inferToolkitHints(text);
  let apps = hints.map((slug) => ({
    slug,
    name: slug,
    description: "",
    connected: connected.has(slug),
  }));

  if (hints.length === 0) {
    try {
      const discovered = await discoverAppsForIntent(
        text,
        Array.from(connected)
      );
      for (const d of discovered) {
        if (!apps.find((a) => a.slug === d.slug)) {
          apps.push(d);
        } else {
          const existing = apps.find((a) => a.slug === d.slug);
          if (existing && d.name) existing.name = d.name;
        }
      }
    } catch {
      /* offline discovery ok */
    }
  } else {
    try {
      const discovered = await discoverAppsForIntent(
        hints.join(" "),
        Array.from(connected)
      );
      for (const d of discovered) {
        const existing = apps.find((a) => a.slug === d.slug);
        if (existing && d.name) existing.name = d.name;
      }
    } catch {
      /* */
    }
  }

  apps = apps
    .filter((a) => connected.has(a.slug) || hints.includes(a.slug))
    .slice(0, 4);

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
          : `Write on ${app.name || app.slug}`,
        toolkit: app.slug,
        toolSlug: tool?.slug,
        args,
        requiresConnection: true,
        requiresApproval: !explicit,
        readOnly: false,
        dependsOn: steps.length ? [steps[steps.length - 1].id] : [],
        status: "pending",
      });
    }
  }

  // Generic CRM only when no specific app was named
  if (
    !steps.length &&
    /\b(lead|customer|crm|research|follow.?up)\b/i.test(text) &&
    !/\b(airtable|hubspot|salesforce|notion|slack|gmail)\b/i.test(text)
  ) {
    const sequence = ["gmail", "hubspot", "slack"];
    for (const slug of sequence) {
      steps.push({
        id: `step_${++i}`,
        title: connected.has(slug)
          ? `Work with ${slug}`
          : `Connect ${slug}`,
        toolkit: slug,
        requiresConnection: true,
        requiresApproval: /hubspot|slack/.test(slug),
        readOnly: slug === "gmail",
        dependsOn: [],
        status: "pending",
      });
      if (!connected.has(slug) && !missingApps.includes(slug)) {
        missingApps.push(slug);
      }
    }
  }

  const runnable = steps.filter(
    (s) => s.toolSlug && connected.has(s.toolkit)
  );

  return {
    objective: text.slice(0, 240),
    steps,
    missingApps: Array.from(new Set(missingApps)),
    needsClarification:
      !steps.length && text.length > 8
        ? "Which app or employee should handle this?"
        : undefined,
    canRunDirectly: runnable.length > 0 && missingApps.length === 0,
  };
}

/** Format plan for chat — never implies work already finished. */
export function formatPlanForChat(plan: ExecutionPlan): string {
  if (plan.needsClarification && !plan.steps.length) {
    return plan.needsClarification;
  }
  const lines: string[] = ["Here’s the plan:"];
  plan.steps.forEach((s, idx) => {
    const flag = s.requiresApproval
      ? " (say approve to run)"
      : !s.toolSlug && s.requiresConnection
        ? " (connect first)"
        : "";
    lines.push(`${idx + 1}. ${s.title}${flag}`);
  });
  if (plan.missingApps.length) {
    lines.push(
      `\nConnect first: ${plan.missingApps.join(", ")}. Open Connections and search for them by name.`
    );
  }
  if (plan.canRunDirectly) {
    lines.push(
      "\nNothing has run yet. Say “run it” or “approve” to execute these steps for real."
    );
  } else if (plan.steps.some((s) => s.toolSlug && !s.readOnly)) {
    lines.push(
      "\nNothing has run yet. Connect the apps above, then say “run it”."
    );
  }
  return lines.join("\n");
}
