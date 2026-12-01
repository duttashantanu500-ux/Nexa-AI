/**
 * Maps Nexa actionIds → live app tool slugs + argument shapes.
 * Universal: any of 2000+ catalogue tools can run for real — never mock.
 * Supports fixed maps + composio:TOOL_SLUG + toolkit.action → TOOLKIT_ACTION.
 */

export type BridgedTool = {
  toolkit: string;
  toolSlug: string;
  buildArgs: (
    config: Record<string, string>,
    ctx?: { list?: string[]; notes?: string[]; report?: string }
  ) => Record<string, unknown>;
};

function passThroughArgs(
  config: Record<string, string>,
  ctx?: { list?: string[]; notes?: string[]; report?: string }
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config || {})) {
    if (!k || k === "toolSlug" || k === "toolkit") continue;
    if (v === undefined || v === null || v === "") continue;
    if (/^\d+$/.test(v)) out[k] = Number(v);
    else if (v === "true" || v === "false") out[k] = v === "true";
    else out[k] = v;
  }
  if (!out.text && !out.message && !out.content && ctx) {
    const body =
      ctx.report ||
      (ctx.notes || []).join("\n") ||
      (ctx.list || []).join("\n") ||
      "";
    if (body) {
      out.text = body;
      out.message = body;
      out.content = body;
    }
  }
  // Allow explicit toolSlug in config without sending it as arg
  return out;
}

const MAP: Record<string, BridgedTool> = {
  "slack.post_message": {
    toolkit: "slack",
    toolSlug: "SLACK_SEND_MESSAGE",
    buildArgs: (config, ctx) => ({
      channel: config.channel || config.channelId || config.channel_id || "",
      text:
        config.text ||
        config.message ||
        ctx?.report ||
        (ctx?.notes || []).join("\n") ||
        "",
    }),
  },
  "slack.list_channels": {
    toolkit: "slack",
    toolSlug: "SLACK_LIST_CHANNELS",
    buildArgs: () => ({}),
  },
  "notion.create_page": {
    toolkit: "notion",
    toolSlug: "NOTION_CREATE_PAGE",
    buildArgs: (config, ctx) => ({
      parent_id: config.parentId || config.parent_id || config.parent || "",
      title: config.title || "Nexa note",
      content:
        config.content ||
        ctx?.report ||
        (ctx?.notes || []).join("\n") ||
        "",
    }),
  },
  "notion.search": {
    toolkit: "notion",
    toolSlug: "NOTION_SEARCH",
    buildArgs: (config) => ({
      query: config.query || config.q || "",
    }),
  },
  "github.list_repos": {
    toolkit: "github",
    toolSlug: "GITHUB_LIST_REPOS_FOR_AUTHENTICATED_USER",
    buildArgs: () => ({}),
  },
  "gmail.fetch_emails": {
    toolkit: "gmail",
    toolSlug: "GMAIL_FETCH_EMAILS",
    buildArgs: (config) => ({
      max_results: Number(config.max || config.limit || 5) || 5,
    }),
  },
  "gmail.send_email": {
    toolkit: "gmail",
    toolSlug: "GMAIL_SEND_EMAIL",
    buildArgs: (config, ctx) => ({
      recipient_email: config.to || config.recipient || config.email || "",
      subject: config.subject || "Message from Nexa",
      body:
        config.body ||
        config.text ||
        ctx?.report ||
        (ctx?.notes || []).join("\n") ||
        "",
    }),
  },
  "outlook.list_messages": {
    toolkit: "outlook",
    toolSlug: "OUTLOOK_LIST_MESSAGES",
    buildArgs: (config) => ({
      max_results: Number(config.max || config.limit || 10) || 10,
    }),
  },
  "googlecalendar.list_events": {
    toolkit: "googlecalendar",
    toolSlug: "GOOGLECALENDAR_LIST_EVENTS",
    buildArgs: () => ({}),
  },
  "googledrive.list_files": {
    toolkit: "googledrive",
    toolSlug: "GOOGLEDRIVE_LIST_FILES",
    buildArgs: () => ({}),
  },
  "linear.list_issues": {
    toolkit: "linear",
    toolSlug: "LINEAR_LIST_ISSUES",
    buildArgs: () => ({}),
  },
  "asana.list_tasks": {
    toolkit: "asana",
    toolSlug: "ASANA_GET_TASKS",
    buildArgs: () => ({}),
  },
  "trello.list_boards": {
    toolkit: "trello",
    toolSlug: "TRELLO_GET_BOARDS",
    buildArgs: () => ({}),
  },
  "jira.list_projects": {
    toolkit: "jira",
    toolSlug: "JIRA_GET_ALL_PROJECTS",
    buildArgs: () => ({}),
  },
  "hubspot.list_contacts": {
    toolkit: "hubspot",
    toolSlug: "HUBSPOT_LIST_CONTACTS",
    buildArgs: () => ({}),
  },
  "shopify.list_products": {
    toolkit: "shopify",
    toolSlug: "SHOPIFY_GET_PRODUCTS",
    buildArgs: (config) => ({
      limit: Number(config.limit || 10) || 10,
    }),
  },
  "airtable.list_bases": {
    toolkit: "airtable",
    toolSlug: "AIRTABLE_LIST_BASES",
    buildArgs: () => ({}),
  },
};

const ALIASES: Record<string, string> = {
  "slack.send_message": "slack.post_message",
  "notion.create": "notion.create_page",
  "gmail.list": "gmail.fetch_emails",
  "gmail.fetch": "gmail.fetch_emails",
  "gmail.send": "gmail.send_email",
  "github.list": "github.list_repos",
  "outlook.list": "outlook.list_messages",
  "googlecalendar.list": "googlecalendar.list_events",
  "googledrive.list": "googledrive.list_files",
  "linear.list": "linear.list_issues",
  "asana.list": "asana.list_tasks",
  "trello.list": "trello.list_boards",
  "jira.list": "jira.list_projects",
  "hubspot.list": "hubspot.list_contacts",
  "shopify.list": "shopify.list_products",
  "airtable.list": "airtable.list_bases",
};

/** Infer toolkit from TOOL_SLUG like GMAIL_SEND_EMAIL → gmail */
function toolkitFromSlug(toolSlug: string): string {
  const s = toolSlug.toUpperCase();
  const known = [
    "GOOGLECALENDAR",
    "GOOGLEDRIVE",
    "GOOGLESHEETS",
    "GOOGLEDOCS",
    "MICROSOFTTEAMS",
    "GMAIL",
    "SLACK",
    "NOTION",
    "GITHUB",
    "OUTLOOK",
    "HUBSPOT",
    "SHOPIFY",
    "AIRTABLE",
    "LINEAR",
    "ASANA",
    "TRELLO",
    "JIRA",
    "DISCORD",
    "STRIPE",
    "ZENDESK",
    "SALESFORCE",
    "FIGMA",
    "CLICKUP",
    "MONDAY",
    "BUFFER",
    "TWITTER",
    "LINKEDIN",
    "YOUTUBE",
  ];
  for (const k of known) {
    if (s.startsWith(k + "_") || s === k) return k.toLowerCase();
  }
  return s.split("_")[0]?.toLowerCase() || "";
}

/**
 * Resolve a bridge for ANY catalogue tool — real execute, never mock:
 * - registry ids (slack.post_message)
 * - dynamic composio:TOOL_SLUG / composio.TOOL_SLUG
 * - raw TOOL_SLUG (GMAIL_FETCH_EMAILS)
 * - toolkit.action_name → TOOLKIT_ACTION_NAME
 */
export function resolveBridgedTool(actionId: string): BridgedTool | null {
  const raw = String(actionId || "").trim();
  if (!raw) return null;

  // local_data.* stays in workflow engine — not a remote app tool
  if (raw.startsWith("local_data.") || raw.startsWith("local.")) {
    return null;
  }

  const id = ALIASES[raw] || raw;
  if (MAP[id]) return MAP[id];

  const dyn = raw.match(/^composio[:./]([A-Za-z0-9_]+)$/i);
  if (dyn) {
    const toolSlug = dyn[1].toUpperCase();
    return {
      toolkit: toolkitFromSlug(toolSlug),
      toolSlug,
      buildArgs: passThroughArgs,
    };
  }

  if (/^[A-Z][A-Z0-9_]+$/.test(raw)) {
    return {
      toolkit: toolkitFromSlug(raw),
      toolSlug: raw,
      buildArgs: passThroughArgs,
    };
  }

  // toolkit.action / toolkit.multi_word → TOOLKIT_MULTI_WORD
  const parts = raw.split(".");
  if (parts.length >= 2) {
    const toolkit = parts[0].toLowerCase().replace(/\s+/g, "");
    const actionPart = parts
      .slice(1)
      .join("_")
      .replace(/[^a-zA-Z0-9_]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "");
    if (toolkit && actionPart) {
      const toolSlug = `${toolkit}_${actionPart}`.toUpperCase();
      return {
        toolkit,
        toolSlug,
        buildArgs: passThroughArgs,
      };
    }
  }

  const slugish = raw.replace(/[^a-zA-Z0-9_]+/g, "_").toUpperCase();
  if (slugish.length >= 3) {
    return {
      toolkit: toolkitFromSlug(slugish),
      toolSlug: slugish,
      buildArgs: passThroughArgs,
    };
  }

  return null;
}

export function toolkitFromActionId(actionId: string): string {
  const bridged = resolveBridgedTool(actionId);
  if (bridged) return bridged.toolkit;
  return String(actionId || "").split(".")[0] || "";
}

/** Fixed-map toolkits (dynamic composio:* still works for others). */
export function bridgedToolkits(): string[] {
  return Array.from(new Set(Object.values(MAP).map((m) => m.toolkit)));
}

/** Build an employee step actionId that runs any catalogue tool. */
export function composioActionId(toolSlug: string): string {
  return `composio:${String(toolSlug || "").toUpperCase()}`;
}
