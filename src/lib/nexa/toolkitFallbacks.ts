/**
 * Known-good read/write tool slugs for high-traffic toolkits.
 * Applied in batches so every connected app can run real work.
 * Unknown apps still use live tool discovery + generic pickers.
 *
 * Batch 1: gmail, slack, notion, github, googledrive, googlecalendar,
 *          outlook, airtable, linear, asana
 * Batch 2: trello, jira, hubspot, shopify, discord, twitter, linkedin,
 *          youtube, stripe, clickup
 * Batch 3+: monday, zendesk, salesforce, figma, buffer, dropbox, box,
 *           zoom, microsoftteams, googlesheets, googledocs, intercom,
 *           mailchimp, todoist, coda
 */

export type ToolkitFallback = {
  toolkit: string;
  readSlug: string;
  readName: string;
  writeSlug?: string;
  writeName?: string;
};

/** Batch 1 + 2 + 3 — expand without waiting; discovery covers the rest of 2000+. */
const FALLBACKS: ToolkitFallback[] = [
  // —— Batch 1 ——
  {
    toolkit: "gmail",
    readSlug: "GMAIL_FETCH_EMAILS",
    readName: "Fetch emails",
    writeSlug: "GMAIL_SEND_EMAIL",
    writeName: "Send email",
  },
  {
    toolkit: "slack",
    readSlug: "SLACK_LIST_CHANNELS",
    readName: "List channels",
    writeSlug: "SLACK_SEND_MESSAGE",
    writeName: "Send message",
  },
  {
    toolkit: "notion",
    readSlug: "NOTION_SEARCH",
    readName: "Search Notion",
    writeSlug: "NOTION_CREATE_PAGE",
    writeName: "Create page",
  },
  {
    toolkit: "github",
    readSlug: "GITHUB_LIST_REPOS_FOR_AUTHENTICATED_USER",
    readName: "List repositories",
    writeSlug: "GITHUB_CREATE_AN_ISSUE",
    writeName: "Create issue",
  },
  {
    toolkit: "googledrive",
    readSlug: "GOOGLEDRIVE_LIST_FILES",
    readName: "List files",
    writeSlug: "GOOGLEDRIVE_CREATE_FILE_FROM_TEXT",
    writeName: "Create file",
  },
  {
    toolkit: "googlecalendar",
    readSlug: "GOOGLECALENDAR_LIST_EVENTS",
    readName: "List events",
    writeSlug: "GOOGLECALENDAR_CREATE_EVENT",
    writeName: "Create event",
  },
  {
    toolkit: "outlook",
    readSlug: "OUTLOOK_LIST_MESSAGES",
    readName: "List messages",
    writeSlug: "OUTLOOK_SEND_EMAIL",
    writeName: "Send email",
  },
  {
    toolkit: "airtable",
    readSlug: "AIRTABLE_LIST_BASES",
    readName: "List bases",
    writeSlug: "AIRTABLE_CREATE_RECORD",
    writeName: "Create record",
  },
  {
    toolkit: "linear",
    readSlug: "LINEAR_LIST_ISSUES",
    readName: "List issues",
    writeSlug: "LINEAR_CREATE_LINEAR_ISSUE",
    writeName: "Create issue",
  },
  {
    toolkit: "asana",
    readSlug: "ASANA_GET_TASKS",
    readName: "List tasks",
    writeSlug: "ASANA_CREATE_TASK",
    writeName: "Create task",
  },
  // —— Batch 2 ——
  {
    toolkit: "trello",
    readSlug: "TRELLO_GET_BOARDS",
    readName: "List boards",
    writeSlug: "TRELLO_CREATE_LIST",
    writeName: "Create list",
  },
  {
    toolkit: "jira",
    readSlug: "JIRA_GET_ALL_PROJECTS",
    readName: "List projects",
    writeSlug: "JIRA_CREATE_ISSUE",
    writeName: "Create issue",
  },
  {
    toolkit: "hubspot",
    readSlug: "HUBSPOT_LIST_CONTACTS",
    readName: "List contacts",
    writeSlug: "HUBSPOT_CREATE_CONTACT",
    writeName: "Create contact",
  },
  {
    toolkit: "shopify",
    readSlug: "SHOPIFY_GET_PRODUCTS",
    readName: "List products",
    writeSlug: "SHOPIFY_CREATE_PRODUCT",
    writeName: "Create product",
  },
  {
    toolkit: "discord",
    readSlug: "DISCORD_LIST_CHANNELS",
    readName: "List channels",
    writeSlug: "DISCORD_SEND_MESSAGE",
    writeName: "Send message",
  },
  {
    toolkit: "twitter",
    readSlug: "TWITTER_USER_LOOKUP_ME",
    readName: "My profile",
    writeSlug: "TWITTER_CREATION_OF_A_POST",
    writeName: "Create post",
  },
  {
    toolkit: "linkedin",
    readSlug: "LINKEDIN_GET_PROFILE",
    readName: "Get profile",
    writeSlug: "LINKEDIN_CREATE_TEXT_POST",
    writeName: "Create post",
  },
  {
    toolkit: "youtube",
    readSlug: "YOUTUBE_LIST_CHANNEL_VIDEOS",
    readName: "List videos",
    writeSlug: undefined,
    writeName: undefined,
  },
  {
    toolkit: "stripe",
    readSlug: "STRIPE_LIST_CUSTOMERS",
    readName: "List customers",
    writeSlug: "STRIPE_CREATE_CUSTOMER",
    writeName: "Create customer",
  },
  {
    toolkit: "clickup",
    readSlug: "CLICKUP_GET_TASKS",
    readName: "List tasks",
    writeSlug: "CLICKUP_CREATE_TASK",
    writeName: "Create task",
  },
  // —— Batch 3 (continue without waiting) ——
  {
    toolkit: "monday",
    readSlug: "MONDAY_LIST_BOARDS",
    readName: "List boards",
    writeSlug: "MONDAY_CREATE_ITEM",
    writeName: "Create item",
  },
  {
    toolkit: "zendesk",
    readSlug: "ZENDESK_LIST_TICKETS",
    readName: "List tickets",
    writeSlug: "ZENDESK_CREATE_TICKET",
    writeName: "Create ticket",
  },
  {
    toolkit: "salesforce",
    readSlug: "SALESFORCE_SEARCH_CONTACTS",
    readName: "Search contacts",
    writeSlug: "SALESFORCE_CREATE_CONTACT",
    writeName: "Create contact",
  },
  {
    toolkit: "figma",
    readSlug: "FIGMA_GET_FILE",
    readName: "Get file",
    writeSlug: undefined,
    writeName: undefined,
  },
  {
    toolkit: "buffer",
    readSlug: "BUFFER_GET_PENDING_UPDATES",
    readName: "Pending updates",
    writeSlug: "BUFFER_CREATE_UPDATE",
    writeName: "Create update",
  },
  {
    toolkit: "dropbox",
    readSlug: "DROPBOX_LIST_FILES",
    readName: "List files",
    writeSlug: "DROPBOX_CREATE_FOLDER",
    writeName: "Create folder",
  },
  {
    toolkit: "box",
    readSlug: "BOX_LIST_FOLDER_ITEMS",
    readName: "List folder",
    writeSlug: "BOX_CREATE_FOLDER",
    writeName: "Create folder",
  },
  {
    toolkit: "zoom",
    readSlug: "ZOOM_LIST_MEETINGS",
    readName: "List meetings",
    writeSlug: "ZOOM_CREATE_MEETING",
    writeName: "Create meeting",
  },
  {
    toolkit: "microsoftteams",
    readSlug: "MICROSOFTTEAMS_LIST_CHANNELS",
    readName: "List channels",
    writeSlug: "MICROSOFTTEAMS_SEND_MESSAGE",
    writeName: "Send message",
  },
  {
    toolkit: "googlesheets",
    readSlug: "GOOGLESHEETS_LIST_SPREADSHEETS",
    readName: "List spreadsheets",
    writeSlug: "GOOGLESHEETS_CREATE_GOOGLE_SHEET1",
    writeName: "Create spreadsheet",
  },
  {
    toolkit: "googledocs",
    readSlug: "GOOGLEDOCS_SEARCH_DOCUMENTS",
    readName: "Search documents",
    writeSlug: "GOOGLEDOCS_CREATE_DOCUMENT",
    writeName: "Create document",
  },
  {
    toolkit: "intercom",
    readSlug: "INTERCOM_LIST_CONTACTS",
    readName: "List contacts",
    writeSlug: "INTERCOM_CREATE_CONTACT",
    writeName: "Create contact",
  },
  {
    toolkit: "mailchimp",
    readSlug: "MAILCHIMP_LIST_AUDIENCES",
    readName: "List audiences",
    writeSlug: "MAILCHIMP_ADD_MEMBER_TO_LIST",
    writeName: "Add member",
  },
  {
    toolkit: "todoist",
    readSlug: "TODOIST_LIST_TASKS",
    readName: "List tasks",
    writeSlug: "TODOIST_CREATE_TASK",
    writeName: "Create task",
  },
  {
    toolkit: "coda",
    readSlug: "CODA_LIST_DOCS",
    readName: "List docs",
    writeSlug: "CODA_CREATE_DOC",
    writeName: "Create doc",
  },
];

const BY_TOOLKIT = new Map(
  FALLBACKS.map((f) => [f.toolkit.toLowerCase(), f] as const)
);

export function getToolkitFallback(toolkit: string): ToolkitFallback | null {
  const key = String(toolkit || "")
    .toLowerCase()
    .replace(/\s+/g, "");
  return BY_TOOLKIT.get(key) || null;
}

export function getReadFallback(
  toolkit: string
): { slug: string; name: string; toolkit: string } | null {
  const f = getToolkitFallback(toolkit);
  if (!f) return null;
  return { slug: f.readSlug, name: f.readName, toolkit: f.toolkit };
}

export function getWriteFallback(
  toolkit: string
): { slug: string; name: string; toolkit: string } | null {
  const f = getToolkitFallback(toolkit);
  if (!f?.writeSlug) return null;
  return {
    slug: f.writeSlug,
    name: f.writeName || f.writeSlug,
    toolkit: f.toolkit,
  };
}

/** Covered toolkits count (batches shipped so far). */
export function coveredToolkitCount(): number {
  return FALLBACKS.length;
}

export function allCoveredToolkits(): string[] {
  return FALLBACKS.map((f) => f.toolkit);
}

/**
 * Generic slug guesses when discovery returns empty and no hardcoded fallback.
 * Used for the long tail of 2000+ apps — still real execute, not mock.
 */
export function guessGenericReadSlug(toolkit: string): string {
  const tk = String(toolkit || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return `${tk}_LIST`;
}

export function guessGenericWriteSlug(toolkit: string, intent: string): string {
  const tk = String(toolkit || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (/send|post|message/i.test(intent)) return `${tk}_SEND_MESSAGE`;
  if (/create|add|new/i.test(intent)) return `${tk}_CREATE`;
  if (/update|edit/i.test(intent)) return `${tk}_UPDATE`;
  return `${tk}_CREATE`;
}
