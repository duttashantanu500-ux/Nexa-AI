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
  "googlesheets.list_spreadsheets": {
    toolkit: "googlesheets",
    toolSlug: "GOOGLESHEETS_LIST_SPREADSHEETS",
    buildArgs: () => ({}),
  },
  "googledocs.create_document": {
    toolkit: "googledocs",
    toolSlug: "GOOGLEDOCS_CREATE_DOCUMENT",
    buildArgs: (config, ctx) => ({
      title: config.title || "Nexa document",
      text:
        config.text ||
        config.content ||
        ctx?.report ||
        (ctx?.notes || []).join("\n") ||
        "",
    }),
  },
  "onedrive.list_files": {
    toolkit: "onedrive",
    toolSlug: "ONEDRIVE_LIST_FILES",
    buildArgs: () => ({}),
  },
  "discord.send_message": {
    toolkit: "discord",
    toolSlug: "DISCORD_SEND_MESSAGE",
    buildArgs: (config, ctx) => ({
      channel_id: config.channelId || config.channel_id || config.channel || "",
      content:
        config.text ||
        config.message ||
        config.content ||
        ctx?.report ||
        (ctx?.notes || []).join("\n") ||
        "",
    }),
  },
  "buffer.create_post": {
    toolkit: "buffer",
    toolSlug: "BUFFER_CREATE_POST",
    buildArgs: (config, ctx) => ({
      text:
        config.text ||
        config.message ||
        ctx?.report ||
        (ctx?.notes || []).join("\n") ||
        "",
    }),
  },
  "linkedin.create_post": {
    toolkit: "linkedin",
    toolSlug: "LINKEDIN_CREATE_POST",
    buildArgs: (config, ctx) => ({
      text:
        config.text ||
        config.message ||
        ctx?.report ||
        (ctx?.notes || []).join("\n") ||
        "",
    }),
  },
  "twitter.create_tweet": {
    toolkit: "twitter",
    toolSlug: "TWITTER_CREATION_OF_A_TWEET",
    buildArgs: (config, ctx) => ({
      text:
        config.text ||
        config.message ||
        ctx?.report ||
        (ctx?.notes || []).join("\n") ||
        "",
    }),
  },
  "youtube.list_videos": {
    toolkit: "youtube",
    toolSlug: "YOUTUBE_LIST_CHANNEL_VIDEOS",
    buildArgs: () => ({}),
  },
  "supabase.list_tables": {
    toolkit: "supabase",
    toolSlug: "SUPABASE_LIST_TABLES",
    buildArgs: () => ({}),
  },
  "dropbox.list_files": {
    toolkit: "dropbox",
    toolSlug: "DROPBOX_LIST_FILES",
    buildArgs: () => ({}),
  },
  "salesforce.list_contacts": {
    toolkit: "salesforce",
    toolSlug: "SALESFORCE_LIST_CONTACTS",
    buildArgs: () => ({}),
  },
  "pipedrive.list_deals": {
    toolkit: "pipedrive",
    toolSlug: "PIPEDRIVE_LIST_DEALS",
    buildArgs: () => ({}),
  },
  "zendesk.list_tickets": {
    toolkit: "zendesk",
    toolSlug: "ZENDESK_LIST_TICKETS",
    buildArgs: () => ({}),
  },
  "freshdesk.list_tickets": {
    toolkit: "freshdesk",
    toolSlug: "FRESHDESK_LIST_TICKETS",
    buildArgs: () => ({}),
  },
  "intercom.list_contacts": {
    toolkit: "intercom",
    toolSlug: "INTERCOM_LIST_CONTACTS",
    buildArgs: () => ({}),
  },
  "calendly.list_events": {
    toolkit: "calendly",
    toolSlug: "CALENDLY_LIST_EVENTS",
    buildArgs: () => ({}),
  },
  "mailchimp.list_campaigns": {
    toolkit: "mailchimp",
    toolSlug: "MAILCHIMP_LIST_CAMPAIGNS",
    buildArgs: () => ({}),
  },
  "gitlab.list_projects": {
    toolkit: "gitlab",
    toolSlug: "GITLAB_LIST_PROJECTS",
    buildArgs: () => ({}),
  },
  "sentry.list_issues": {
    toolkit: "sentry",
    toolSlug: "SENTRY_LIST_ISSUES",
    buildArgs: () => ({}),
  },
  "zoom.list_meetings": {
    toolkit: "zoom",
    toolSlug: "ZOOM_LIST_MEETINGS",
    buildArgs: () => ({}),
  },
  "brevo.list_contacts": {
    toolkit: "brevo",
    toolSlug: "BREVO_LIST_CONTACTS",
    buildArgs: () => ({}),
  },
  "klaviyo.list_profiles": {
    toolkit: "klaviyo",
    toolSlug: "KLAVIYO_LIST_PROFILES",
    buildArgs: () => ({}),
  },
  "activecampaign.list_contacts": {
    toolkit: "activecampaign",
    toolSlug: "ACTIVECAMPAIGN_LIST_CONTACTS",
    buildArgs: () => ({}),
  },
  "googleads.list_campaigns": {
    toolkit: "googleads",
    toolSlug: "GOOGLEADS_LIST_CAMPAIGNS",
    buildArgs: () => ({}),
  },
  "googleanalytics.list_accounts": {
    toolkit: "googleanalytics",
    toolSlug: "GOOGLEANALYTICS_LIST_ACCOUNTS",
    buildArgs: () => ({}),
  },
  "shopify.list_orders": {
    toolkit: "shopify",
    toolSlug: "SHOPIFY_GET_ORDERS",
    buildArgs: (config) => ({
      limit: Number(config.limit || 10) || 10,
    }),
  },
  "box.list_items": {
    toolkit: "box",
    toolSlug: "BOX_LIST_ITEMS",
    buildArgs: () => ({}),
  },
  "microsoftteams.list_channels": {
    toolkit: "microsoftteams",
    toolSlug: "MICROSOFTTEAMS_LIST_CHANNELS",
    buildArgs: () => ({}),
  },
  "sendgrid.list_contacts": {
    toolkit: "sendgrid",
    toolSlug: "SENDGRID_LIST_CONTACTS",
    buildArgs: () => ({}),
  },
  "resend.list_emails": {
    toolkit: "resend",
    toolSlug: "RESEND_LIST_EMAILS",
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
  "salesforce.list": "salesforce.list_contacts",
  "pipedrive.list": "pipedrive.list_deals",
  "zendesk.list": "zendesk.list_tickets",
  "freshdesk.list": "freshdesk.list_tickets",
  "intercom.list": "intercom.list_contacts",
  "calendly.list": "calendly.list_events",
  "mailchimp.list": "mailchimp.list_campaigns",
  "gitlab.list": "gitlab.list_projects",
  "sentry.list": "sentry.list_issues",
  "zoom.list": "zoom.list_meetings",
  "brevo.list": "brevo.list_contacts",
  "klaviyo.list": "klaviyo.list_profiles",
  "activecampaign.list": "activecampaign.list_contacts",
  "googleads.list": "googleads.list_campaigns",
  "googleanalytics.list": "googleanalytics.list_accounts",
  "shopify.orders": "shopify.list_orders",
  "box.list": "box.list_items",
  "microsoftteams.list": "microsoftteams.list_channels",
  "sendgrid.list": "sendgrid.list_contacts",
  "resend.list": "resend.list_emails",
};

function toolkitFromSlug(toolSlug: string): string {
  const s = toolSlug.toUpperCase();
  const known = [
    "GOOGLECALENDAR",
    "GOOGLEDRIVE",
    "GOOGLESHEETS",
    "GOOGLEDOCS",
    "GOOGLEADS",
    "GOOGLEANALYTICS",
    "GOOGLESEARCHCONSOLE",
    "GOOGLEMEET",
    "GOOGLEFORMS",
    "GOOGLETASKS",
    "MICROSOFTTEAMS",
    "GMAIL",
    "SLACK",
    "NOTION",
    "GITHUB",
    "GITLAB",
    "BITBUCKET",
    "OUTLOOK",
    "ONEDRIVE",
    "HUBSPOT",
    "SALESFORCE",
    "PIPEDRIVE",
    "SHOPIFY",
    "AIRTABLE",
    "LINEAR",
    "ASANA",
    "TRELLO",
    "JIRA",
    "DISCORD",
    "ZENDESK",
    "FRESHDESK",
    "INTERCOM",
    "FIGMA",
    "CLICKUP",
    "MONDAY",
    "BUFFER",
    "TWITTER",
    "LINKEDIN",
    "YOUTUBE",
    "INSTAGRAM",
    "FACEBOOK",
    "REDDIT",
    "PINTEREST",
    "SUPABASE",
    "FIREBASE",
    "DROPBOX",
    "BOX",
    "CALENDLY",
    "SENDGRID",
    "RESEND",
    "MAILCHIMP",
    "BREVO",
    "KLAVIYO",
    "ZOOM",
    "TWILIO",
    "WHATSAPP",
    "SENTRY",
    "POSTMAN",
    "VERCEL",
    "OPENAI",
    "ANTHROPIC",
    "GEMINI",
    "PERPLEXITYAI",
    "GROQCLOUD",
  ];
  for (const k of known) {
    if (s.startsWith(k + "_") || s === k) return k.toLowerCase();
  }
  return s.split("_")[0]?.toLowerCase() || "";
}

export function resolveBridgedTool(actionId: string): BridgedTool | null {
  const raw = String(actionId || "").trim();
  if (!raw) return null;
  if (raw.startsWith("local_data.") || raw.startsWith("local.")) return null;

  const id = ALIASES[raw] || raw;
  if (MAP[id]) return MAP[id];

  const dyn = raw.match(/^composio[:./]([A-Za-z0-9_]+)$/i);
  if (dyn) {
    const toolSlug = dyn[1].toUpperCase();
    return { toolkit: toolkitFromSlug(toolSlug), toolSlug, buildArgs: passThroughArgs };
  }

  if (/^[A-Z][A-Z0-9_]+$/.test(raw)) {
    return { toolkit: toolkitFromSlug(raw), toolSlug: raw, buildArgs: passThroughArgs };
  }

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
      return {
        toolkit,
        toolSlug: `${toolkit}_${actionPart}`.toUpperCase(),
        buildArgs: passThroughArgs,
      };
    }
  }

  const slugish = raw.replace(/[^a-zA-Z0-9_]+/g, "_").toUpperCase();
  if (slugish.length >= 3) {
    return { toolkit: toolkitFromSlug(slugish), toolSlug: slugish, buildArgs: passThroughArgs };
  }
  return null;
}

export function toolkitFromActionId(actionId: string): string {
  const bridged = resolveBridgedTool(actionId);
  if (bridged) return bridged.toolkit;
  return String(actionId || "").split(".")[0] || "";
}

export function bridgedToolkits(): string[] {
  return Array.from(new Set(Object.values(MAP).map((m) => m.toolkit)));
}

export function composioActionId(toolSlug: string): string {
  return `composio:${String(toolSlug || "").toUpperCase()}`;
}
