/**
 * Known-good read/write tool slugs for the launch 100 toolkits.
 * Discovery still wins when Composio returns live tools; these are safe defaults
 * so chat/plan/execute can work for every connected app (draft → review → approve → run).
 */

export type ToolkitFallback = {
  toolkit: string;
  readSlug: string;
  readName: string;
  writeSlug?: string;
  writeName?: string;
};

const FALLBACKS: ToolkitFallback[] = [
  // CRM & sales
  { toolkit: "agilecrm", readSlug: "AGILECRM_LIST_CONTACTS", readName: "List contacts", writeSlug: "AGILECRM_CREATE_CONTACT", writeName: "Create contact" },
  { toolkit: "hubspot", readSlug: "HUBSPOT_LIST_CONTACTS", readName: "List contacts", writeSlug: "HUBSPOT_CREATE_CONTACT", writeName: "Create contact" },
  { toolkit: "salesforce", readSlug: "SALESFORCE_LIST_CONTACTS", readName: "List contacts" },
  { toolkit: "pipedrive", readSlug: "PIPEDRIVE_LIST_DEALS", readName: "List deals" },
  { toolkit: "zoho", readSlug: "ZOHO_LIST_CONTACTS", readName: "List contacts" },
  { toolkit: "freshsales", readSlug: "FRESHSALES_LIST_CONTACTS", readName: "List contacts" },
  { toolkit: "close", readSlug: "CLOSE_LIST_LEADS", readName: "List leads" },
  { toolkit: "attio", readSlug: "ATTIO_LIST_RECORDS", readName: "List records" },
  { toolkit: "monday", readSlug: "MONDAY_LIST_BOARDS", readName: "List boards" },
  { toolkit: "zendesksell", readSlug: "ZENDESKSELL_LIST_CONTACTS", readName: "List contacts" },
  { toolkit: "copper", readSlug: "COPPER_LIST_PEOPLE", readName: "List people" },

  // AI & models
  { toolkit: "openai", readSlug: "OPENAI_LIST_MODELS", readName: "List models" },
  { toolkit: "anthropic", readSlug: "ANTHROPIC_LIST_MODELS", readName: "List models" },
  { toolkit: "gemini", readSlug: "GEMINI_LIST_MODELS", readName: "List models" },
  { toolkit: "perplexityai", readSlug: "PERPLEXITYAI_CHAT_COMPLETIONS", readName: "Chat" },
  { toolkit: "groqcloud", readSlug: "GROQCLOUD_LIST_MODELS", readName: "List models" },
  { toolkit: "cohere", readSlug: "COHERE_LIST_MODELS", readName: "List models" },
  { toolkit: "mistral_ai", readSlug: "MISTRAL_AI_LIST_MODELS", readName: "List models" },
  { toolkit: "huggingface", readSlug: "HUGGINGFACE_LIST_MODELS", readName: "List models" },
  { toolkit: "replicate", readSlug: "REPLICATE_LIST_MODELS", readName: "List models" },
  { toolkit: "elevenlabs", readSlug: "ELEVENLABS_LIST_VOICES", readName: "List voices" },

  // Social
  { toolkit: "instagram", readSlug: "INSTAGRAM_GET_IG_USER_MEDIA", readName: "List recent media" },
  { toolkit: "facebook", readSlug: "FACEBOOK_LIST_PAGES", readName: "List pages", writeSlug: "FACEBOOK_CREATE_POST", writeName: "Create post" },
  { toolkit: "linkedin", readSlug: "LINKEDIN_GET_MY_INFO", readName: "My profile", writeSlug: "LINKEDIN_CREATE_POST", writeName: "Create post" },
  { toolkit: "twitter", readSlug: "TWITTER_USER_LOOKUP_BY_USERNAME", readName: "Lookup user", writeSlug: "TWITTER_CREATION_OF_A_TWEET", writeName: "Create tweet" },
  { toolkit: "tiktok", readSlug: "TIKTOK_LIST_VIDEOS", readName: "List videos" },
  { toolkit: "youtube", readSlug: "YOUTUBE_LIST_CHANNEL_VIDEOS", readName: "List videos" },
  { toolkit: "reddit", readSlug: "REDDIT_LIST_POSTS", readName: "List posts", writeSlug: "REDDIT_CREATE_POST", writeName: "Create post" },
  { toolkit: "pinterest", readSlug: "PINTEREST_LIST_BOARDS", readName: "List boards", writeSlug: "PINTEREST_CREATE_PIN", writeName: "Create pin" },
  { toolkit: "threads", readSlug: "THREADS_GET_USER_PROFILE", readName: "Profile", writeSlug: "THREADS_CREATE_POST", writeName: "Create post" },
  { toolkit: "buffer", readSlug: "BUFFER_GET_PENDING_UPDATES", readName: "Pending updates", writeSlug: "BUFFER_CREATE_POST", writeName: "Create post" },

  // Developer
  { toolkit: "github", readSlug: "GITHUB_LIST_REPOS_FOR_AUTHENTICATED_USER", readName: "List repositories", writeSlug: "GITHUB_CREATE_AN_ISSUE", writeName: "Create issue" },
  { toolkit: "gitlab", readSlug: "GITLAB_LIST_PROJECTS", readName: "List projects", writeSlug: "GITLAB_CREATE_ISSUE", writeName: "Create issue" },
  { toolkit: "bitbucket", readSlug: "BITBUCKET_LIST_REPOSITORIES", readName: "List repositories" },
  { toolkit: "jira", readSlug: "JIRA_GET_ALL_PROJECTS", readName: "List projects", writeSlug: "JIRA_CREATE_ISSUE", writeName: "Create issue" },
  { toolkit: "linear", readSlug: "LINEAR_LIST_ISSUES", readName: "List issues", writeSlug: "LINEAR_CREATE_ISSUE", writeName: "Create issue" },
  { toolkit: "sentry", readSlug: "SENTRY_LIST_ISSUES", readName: "List issues" },
  { toolkit: "vercel", readSlug: "VERCEL_LIST_PROJECTS", readName: "List projects" },
  { toolkit: "netlify_mcp", readSlug: "NETLIFY_LIST_SITES", readName: "List sites" },
  { toolkit: "dockerhub", readSlug: "DOCKERHUB_LIST_REPOSITORIES", readName: "List repositories" },
  { toolkit: "postman", readSlug: "POSTMAN_LIST_COLLECTIONS", readName: "List collections" },

  // Productivity
  { toolkit: "gmail", readSlug: "GMAIL_FETCH_EMAILS", readName: "Fetch emails", writeSlug: "GMAIL_SEND_EMAIL", writeName: "Send email" },
  { toolkit: "googlecalendar", readSlug: "GOOGLECALENDAR_LIST_EVENTS", readName: "List events", writeSlug: "GOOGLECALENDAR_CREATE_EVENT", writeName: "Create event" },
  { toolkit: "googledrive", readSlug: "GOOGLEDRIVE_LIST_FILES", readName: "List files" },
  { toolkit: "googlesheets", readSlug: "GOOGLESHEETS_LIST_SPREADSHEETS", readName: "List spreadsheets" },
  { toolkit: "googledocs", readSlug: "GOOGLEDOCS_SEARCH_DOCUMENTS", readName: "Search docs", writeSlug: "GOOGLEDOCS_CREATE_DOCUMENT", writeName: "Create document" },
  { toolkit: "outlook", readSlug: "OUTLOOK_LIST_MESSAGES", readName: "List messages", writeSlug: "OUTLOOK_SEND_EMAIL", writeName: "Send email" },
  { toolkit: "onedrive", readSlug: "ONEDRIVE_LIST_FILES", readName: "List files" },
  { toolkit: "notion", readSlug: "NOTION_SEARCH", readName: "Search Notion", writeSlug: "NOTION_CREATE_PAGE", writeName: "Create page" },
  { toolkit: "slack", readSlug: "SLACK_LIST_ALL_CHANNELS", readName: "List channels", writeSlug: "SLACK_SEND_MESSAGE", writeName: "Send message" },
  { toolkit: "airtable", readSlug: "AIRTABLE_LIST_BASES", readName: "List bases", writeSlug: "AIRTABLE_CREATE_RECORD", writeName: "Create record" },

  // Communication
  { toolkit: "discord", readSlug: "DISCORD_LIST_CHANNELS", readName: "List channels", writeSlug: "DISCORD_SEND_MESSAGE", writeName: "Send message" },
  { toolkit: "telegram", readSlug: "TELEGRAM_GET_UPDATES", readName: "Get updates", writeSlug: "TELEGRAM_SEND_MESSAGE", writeName: "Send message" },
  { toolkit: "whatsapp", readSlug: "WHATSAPP_LIST_TEMPLATES", readName: "List templates", writeSlug: "WHATSAPP_SEND_MESSAGE", writeName: "Send message" },
  { toolkit: "twilio", readSlug: "TWILIO_LIST_MESSAGES", readName: "List messages", writeSlug: "TWILIO_SEND_SMS", writeName: "Send SMS" },
  { toolkit: "zoom", readSlug: "ZOOM_LIST_MEETINGS", readName: "List meetings", writeSlug: "ZOOM_CREATE_MEETING", writeName: "Create meeting" },
  { toolkit: "googlemeet", readSlug: "GOOGLEMEET_LIST_CONFERENCE_RECORDS", readName: "List meetings" },
  { toolkit: "microsoftteams", readSlug: "MICROSOFTTEAMS_LIST_CHANNELS", readName: "List channels", writeSlug: "MICROSOFTTEAMS_SEND_MESSAGE", writeName: "Send message" },
  { toolkit: "sendgrid", readSlug: "SENDGRID_LIST_CONTACTS", readName: "List contacts", writeSlug: "SENDGRID_SEND_EMAIL", writeName: "Send email" },
  { toolkit: "mailgun", readSlug: "MAILGUN_LIST_DOMAINS", readName: "List domains", writeSlug: "MAILGUN_SEND_EMAIL", writeName: "Send email" },
  { toolkit: "resend", readSlug: "RESEND_LIST_EMAILS", readName: "List emails", writeSlug: "RESEND_SEND_EMAIL", writeName: "Send email" },

  // Marketing
  { toolkit: "mailchimp", readSlug: "MAILCHIMP_LIST_CAMPAIGNS", readName: "List campaigns" },
  { toolkit: "brevo", readSlug: "BREVO_LIST_CONTACTS", readName: "List contacts" },
  { toolkit: "klaviyo", readSlug: "KLAVIYO_LIST_PROFILES", readName: "List profiles" },
  { toolkit: "activecampaign", readSlug: "ACTIVECAMPAIGN_LIST_CONTACTS", readName: "List contacts" },
  { toolkit: "customerio", readSlug: "CUSTOMERIO_LIST_CUSTOMERS", readName: "List customers" },
  { toolkit: "kit", readSlug: "KIT_LIST_SUBSCRIBERS", readName: "List subscribers" },
  { toolkit: "linkedin_ads", readSlug: "LINKEDIN_ADS_LIST_CAMPAIGNS", readName: "List campaigns" },
  { toolkit: "googleads", readSlug: "GOOGLEADS_LIST_CAMPAIGNS", readName: "List campaigns" },
  { toolkit: "metaads", readSlug: "METAADS_LIST_CAMPAIGNS", readName: "List campaigns" },
  { toolkit: "semrush", readSlug: "SEMRUSH_DOMAIN_OVERVIEW", readName: "Domain overview" },
  { toolkit: "ahrefs", readSlug: "AHREFS_SITE_EXPLORER_OVERVIEW", readName: "Site explorer overview" },
  { toolkit: "googleanalytics", readSlug: "GOOGLEANALYTICS_LIST_ACCOUNTS", readName: "List accounts" },
  { toolkit: "googlesearchconsole", readSlug: "GOOGLESEARCHCONSOLE_LIST_SITES", readName: "List sites" },

  // Support
  { toolkit: "zendesk", readSlug: "ZENDESK_LIST_TICKETS", readName: "List tickets", writeSlug: "ZENDESK_CREATE_TICKET", writeName: "Create ticket" },
  { toolkit: "freshdesk", readSlug: "FRESHDESK_LIST_TICKETS", readName: "List tickets" },
  { toolkit: "intercom", readSlug: "INTERCOM_LIST_CONTACTS", readName: "List contacts" },
  { toolkit: "helpscout", readSlug: "HELPSCOUT_LIST_CONVERSATIONS", readName: "List conversations" },
  { toolkit: "crisp", readSlug: "CRISP_LIST_CONVERSATIONS", readName: "List conversations" },
  { toolkit: "gorgias", readSlug: "GORGIAS_LIST_TICKETS", readName: "List tickets" },
  { toolkit: "tawkto", readSlug: "TAWKTO_LIST_CHATS", readName: "List chats" },
  { toolkit: "jiraservicemanagement", readSlug: "JIRASERVICEMANAGEMENT_LIST_REQUESTS", readName: "List requests" },
  { toolkit: "front", readSlug: "FRONT_LIST_CONVERSATIONS", readName: "List conversations" },
  { toolkit: "zohodesk", readSlug: "ZOHODESK_LIST_TICKETS", readName: "List tickets" },

  // E-commerce
  { toolkit: "shopify", readSlug: "SHOPIFY_GET_PRODUCTS", readName: "List products" },
  { toolkit: "woocommerce", readSlug: "WOOCOMMERCE_LIST_PRODUCTS", readName: "List products" },
  { toolkit: "amazonsellercentral", readSlug: "AMAZONSELLERCENTRAL_LIST_ORDERS", readName: "List orders" },
  { toolkit: "etsy", readSlug: "ETSY_LIST_LISTINGS", readName: "List listings" },
  { toolkit: "bigcommerce", readSlug: "BIGCOMMERCE_LIST_PRODUCTS", readName: "List products" },
  { toolkit: "wix", readSlug: "WIX_LIST_PRODUCTS", readName: "List products" },
  { toolkit: "squarespace", readSlug: "SQUARESPACE_LIST_PRODUCTS", readName: "List products" },
  { toolkit: "magento", readSlug: "MAGENTO_LIST_PRODUCTS", readName: "List products" },
  { toolkit: "prestashop", readSlug: "PRESTASHOP_LIST_PRODUCTS", readName: "List products" },
  { toolkit: "ecwid", readSlug: "ECWID_LIST_PRODUCTS", readName: "List products" },

  // Data & forms
  { toolkit: "supabase", readSlug: "SUPABASE_LIST_TABLES", readName: "List tables" },
  { toolkit: "firebase", readSlug: "FIREBASE_LIST_COLLECTIONS", readName: "List collections" },
  { toolkit: "postgresql", readSlug: "POSTGRESQL_LIST_TABLES", readName: "List tables" },
  { toolkit: "mysql", readSlug: "MYSQL_LIST_TABLES", readName: "List tables" },
  { toolkit: "dropbox", readSlug: "DROPBOX_LIST_FILES", readName: "List files" },
  { toolkit: "box", readSlug: "BOX_LIST_ITEMS", readName: "List items" },
  { toolkit: "typeform", readSlug: "TYPEFORM_LIST_FORMS", readName: "List forms" },
  { toolkit: "googleforms", readSlug: "GOOGLEFORMS_LIST_FORMS", readName: "List forms" },
  { toolkit: "calendly", readSlug: "CALENDLY_LIST_EVENTS", readName: "List events" },
  { toolkit: "googletasks", readSlug: "GOOGLETASKS_LIST_TASKS", readName: "List tasks", writeSlug: "GOOGLETASKS_CREATE_TASK", writeName: "Create task" },

  // Extra residual toolkits (not in launch 100, kept for discovery)
  { toolkit: "asana", readSlug: "ASANA_GET_TASKS", readName: "List tasks", writeSlug: "ASANA_CREATE_TASK", writeName: "Create task" },
  { toolkit: "trello", readSlug: "TRELLO_GET_BOARDS", readName: "List boards", writeSlug: "TRELLO_CREATE_CARD", writeName: "Create card" },
  { toolkit: "clickup", readSlug: "CLICKUP_LIST_TASKS", readName: "List tasks", writeSlug: "CLICKUP_CREATE_TASK", writeName: "Create task" },
  { toolkit: "figma", readSlug: "FIGMA_GET_FILE", readName: "Get file" },
  { toolkit: "stripe", readSlug: "STRIPE_LIST_CUSTOMERS", readName: "List customers" },
];

export function getToolkitFallback(toolkit: string): ToolkitFallback | null {
  const key = String(toolkit || "").toLowerCase().trim();
  if (!key) return null;
  return FALLBACKS.find((f) => f.toolkit === key) || null;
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

export function coveredToolkitCount(): number {
  return FALLBACKS.length;
}

export function allCoveredToolkits(): string[] {
  return FALLBACKS.map((f) => f.toolkit);
}

/** True when every launch-catalogue slug has at least a read fallback. */
export function launchCatalogueFullyCovered(launchSlugs: string[]): {
  ok: boolean;
  missing: string[];
} {
  const covered = new Set(allCoveredToolkits().map((s) => s.toLowerCase()));
  const missing = launchSlugs
    .map((s) => s.toLowerCase())
    .filter((s) => s && !covered.has(s));
  return { ok: missing.length === 0, missing };
}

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
