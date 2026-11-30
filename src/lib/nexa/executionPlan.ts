/**
 * Multi-step execution planner for Nexa main chat / workforce.
 * Builds dependency-aware plans from natural language.
 * Never invents tool results — only plans steps for real execution.
 */

import {
  discoverAppsForIntent,
  discoverToolsForToolkit,
  inferToolkitHints,
  type DiscoveredTool,
} from "./capabilityDiscovery";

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

/** Known-good read tools when discovery returns obscure/wrong matches. */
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
};

function isWriteIntent(text: string): boolean {
  return /\b(send|post|create|add|update|delete|remove|write|compose|publish|invite)\b/i.test(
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

  // Hard demote noise tools that match loose keywords
  if (
    /cse|identity|admin|delete|send|create|update|revoke|permission|profile|assistant|settings|label|draft|watch|batch/i.test(
      blob
    )
  ) {
    score -= 40;
  }

  // Strong prefer core read actions
  if (/fetch_emails|list_messages|list_channels|list_repos|list_events|list_files/i.test(blob))
    score += 30;
  if (/gmail_fetch|slack_list_channel|notion_search|github_list_repo/i.test(blob))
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
    // Only trust discovery when confidence is high; otherwise use known-good fallback
    if (best && score >= 20) return best;
  }

  return fallback;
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

  if (apps.length < 2 && text.length > 12) {
    try {
      const discovered = await discoverAppsForIntent(
        text,
        Array.from(connected)
      );
      for (const d of discovered) {
        if (!apps.find((a) => a.slug === d.slug)) {
          apps.push(d);
        }
      }
    } catch {
      /* offline discovery ok */
    }
  }

  apps = apps.slice(0, 5);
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

    if (read) {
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
      steps.push({
        id: `step_${++i}`,
        title: `Write action on ${app.name || app.slug} (needs approval)`,
        toolkit: app.slug,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: steps.length ? [steps[steps.length - 1].id] : [],
        status: "pending",
      });
    }
  }

  if (!steps.length && /\b(lead|customer|crm|research|follow.?up)\b/i.test(text)) {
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
    (s) =>
      s.toolSlug &&
      s.readOnly &&
      connected.has(s.toolkit) &&
      !s.requiresApproval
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

/** Format plan for chat (no fake success). */
export function formatPlanForChat(plan: ExecutionPlan): string {
  if (plan.needsClarification && !plan.steps.length) {
    return plan.needsClarification;
  }
  const lines: string[] = ["Here’s the plan:"];
  plan.steps.forEach((s, idx) => {
    const flag = s.requiresApproval
      ? " (approval)"
      : !s.toolSlug && s.requiresConnection
        ? " (connect first)"
        : "";
    lines.push(`${idx + 1}. ${s.title}${flag}`);
  });
  if (plan.missingApps.length) {
    lines.push(
      `\nConnect first: ${plan.missingApps.join(", ")}. Open Connections to link them.`
    );
  }
  if (plan.canRunDirectly) {
    lines.push("\nI can run the read steps now if you want — say “run it”.");
  }
  return lines.join("\n");
}
