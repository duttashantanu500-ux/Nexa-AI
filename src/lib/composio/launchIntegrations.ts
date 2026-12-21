/**
 * Nexa launch catalogue: exactly 100 curated app integrations.
 * Only entries returned by the live provider catalogue are exposed/connectable.
 * No payment gateways, banking, financial accounts, or money-movement tools.
 */
export type LaunchIntegration = { slug: string; name: string; category: string; aliases?: string[] };

export const LAUNCH_INTEGRATIONS: LaunchIntegration[] = [
  // CRM & sales (10)
  { slug: "hubspot", name: "HubSpot", category: "CRM & Sales" },
  { slug: "salesforce", name: "Salesforce", category: "CRM & Sales" },
  { slug: "pipedrive", name: "Pipedrive", category: "CRM & Sales" },
  { slug: "zoho", name: "Zoho CRM", category: "CRM & Sales", aliases: ["zohocrm"] },
  { slug: "freshsales", name: "Freshsales", category: "CRM & Sales" },
  { slug: "close", name: "Close", category: "CRM & Sales" },
  { slug: "attio", name: "Attio", category: "CRM & Sales" },
  { slug: "monday", name: "Monday", category: "CRM & Sales", aliases: ["mondaycrm"] },
  { slug: "zendesksell", name: "Zendesk Sell", category: "CRM & Sales" },
  { slug: "copper", name: "Copper", category: "CRM & Sales" },

  // AI & models (10)
  { slug: "openai", name: "OpenAI", category: "AI & Models" },
  { slug: "anthropic", name: "Anthropic", category: "AI & Models" },
  { slug: "gemini", name: "Google Gemini", category: "AI & Models", aliases: ["google_gemini"] },
  { slug: "perplexityai", name: "Perplexity", category: "AI & Models", aliases: ["perplexity"] },
  { slug: "groqcloud", name: "Groq", category: "AI & Models", aliases: ["groq"] },
  { slug: "cohere", name: "Cohere", category: "AI & Models" },
  { slug: "mistral_ai", name: "Mistral", category: "AI & Models", aliases: ["mistral"] },
  { slug: "huggingface", name: "Hugging Face", category: "AI & Models" },
  { slug: "replicate", name: "Replicate", category: "AI & Models" },
  { slug: "elevenlabs", name: "ElevenLabs", category: "AI & Models" },

  // Social media (10)
  { slug: "instagram", name: "Instagram", category: "Social Media" },
  { slug: "facebook", name: "Facebook Pages", category: "Social Media" },
  { slug: "linkedin", name: "LinkedIn", category: "Social Media" },
  { slug: "twitter", name: "X", category: "Social Media", aliases: ["x"] },
  { slug: "tiktok", name: "TikTok", category: "Social Media" },
  { slug: "youtube", name: "YouTube", category: "Social Media" },
  { slug: "reddit", name: "Reddit", category: "Social Media" },
  { slug: "pinterest", name: "Pinterest", category: "Social Media" },
  { slug: "threads", name: "Threads", category: "Social Media" },
  { slug: "buffer", name: "Buffer", category: "Social Media" },

  // Developer tools (10)
  { slug: "github", name: "GitHub", category: "Developer Tools" },
  { slug: "gitlab", name: "GitLab", category: "Developer Tools" },
  { slug: "bitbucket", name: "Bitbucket", category: "Developer Tools" },
  { slug: "jira", name: "Jira", category: "Developer Tools" },
  { slug: "linear", name: "Linear", category: "Developer Tools" },
  { slug: "sentry", name: "Sentry", category: "Developer Tools" },
  { slug: "vercel", name: "Vercel", category: "Developer Tools" },
  { slug: "netlify_mcp", name: "Netlify", category: "Developer Tools", aliases: ["netlify"] },
  { slug: "dockerhub", name: "Docker Hub", category: "Developer Tools" },
  { slug: "postman", name: "Postman", category: "Developer Tools" },

  // Productivity & workspace (10)
  { slug: "gmail", name: "Gmail", category: "Productivity" },
  { slug: "googlecalendar", name: "Google Calendar", category: "Productivity" },
  { slug: "googledrive", name: "Google Drive", category: "Productivity" },
  { slug: "googlesheets", name: "Google Sheets", category: "Productivity" },
  { slug: "googledocs", name: "Google Docs", category: "Productivity" },
  { slug: "outlook", name: "Outlook", category: "Productivity" },
  { slug: "onedrive", name: "OneDrive", category: "Productivity" },
  { slug: "notion", name: "Notion", category: "Productivity" },
  { slug: "slack", name: "Slack", category: "Productivity" },
  { slug: "airtable", name: "Airtable", category: "Productivity" },

  // Communication (10)
  { slug: "discord", name: "Discord", category: "Communication" },
  { slug: "telegram", name: "Telegram", category: "Communication" },
  { slug: "whatsapp", name: "WhatsApp", category: "Communication", aliases: ["whatsappbusiness"] },
  { slug: "twilio", name: "Twilio", category: "Communication" },
  { slug: "zoom", name: "Zoom", category: "Communication" },
  { slug: "googlemeet", name: "Google Meet", category: "Communication", aliases: ["google_meet"] },
  { slug: "microsoftteams", name: "Microsoft Teams", category: "Communication" },
  { slug: "sendgrid", name: "SendGrid", category: "Communication" },
  { slug: "mailgun", name: "Mailgun", category: "Communication" },
  { slug: "resend", name: "Resend", category: "Communication" },

  // Marketing & advertising (10)
  { slug: "mailchimp", name: "Mailchimp", category: "Marketing" },
  { slug: "brevo", name: "Brevo", category: "Marketing" },
  { slug: "klaviyo", name: "Klaviyo", category: "Marketing" },
  { slug: "activecampaign", name: "ActiveCampaign", category: "Marketing" },
  { slug: "customerio", name: "Customer.io", category: "Marketing" },
  { slug: "kit", name: "Kit", category: "Marketing", aliases: ["convertkit"] },
  { slug: "googleads", name: "Google Ads", category: "Marketing" },
  { slug: "metaads", name: "Meta Ads", category: "Marketing", aliases: ["facebook_ads", "facebookads"] },
  { slug: "googleanalytics", name: "Google Analytics", category: "Marketing" },
  { slug: "googlesearchconsole", name: "Google Search Console", category: "Marketing" },

  // Customer support (10)
  { slug: "zendesk", name: "Zendesk", category: "Customer Support" },
  { slug: "freshdesk", name: "Freshdesk", category: "Customer Support" },
  { slug: "intercom", name: "Intercom", category: "Customer Support" },
  { slug: "helpscout", name: "Help Scout", category: "Customer Support" },
  { slug: "crisp", name: "Crisp", category: "Customer Support" },
  { slug: "gorgias", name: "Gorgias", category: "Customer Support" },
  { slug: "tawkto", name: "Tawk.to", category: "Customer Support" },
  { slug: "jiraservicemanagement", name: "Jira Service Management", category: "Customer Support" },
  { slug: "front", name: "Front", category: "Customer Support" },
  { slug: "zohodesk", name: "Zoho Desk", category: "Customer Support" },

  // E-commerce & store management (10) — no payments or financial accounts
  { slug: "shopify", name: "Shopify", category: "E-commerce & Stores" },
  { slug: "woocommerce", name: "WooCommerce", category: "E-commerce & Stores" },
  { slug: "amazonsellercentral", name: "Amazon Seller Central", category: "E-commerce & Stores" },
  { slug: "etsy", name: "Etsy", category: "E-commerce & Stores" },
  { slug: "bigcommerce", name: "BigCommerce", category: "E-commerce & Stores" },
  { slug: "wix", name: "Wix Stores", category: "E-commerce & Stores" },
  { slug: "squarespace", name: "Squarespace Commerce", category: "E-commerce & Stores" },
  { slug: "magento", name: "Magento / Adobe Commerce", category: "E-commerce & Stores", aliases: ["adobe_commerce"] },
  { slug: "prestashop", name: "PrestaShop", category: "E-commerce & Stores" },
  { slug: "ecwid", name: "Ecwid", category: "E-commerce & Stores" },

  // Databases, storage & forms (10)
  { slug: "supabase", name: "Supabase", category: "Data & Forms" },
  { slug: "firebase", name: "Firebase", category: "Data & Forms" },
  { slug: "postgresql", name: "PostgreSQL", category: "Data & Forms", aliases: ["postgres"] },
  { slug: "mysql", name: "MySQL", category: "Data & Forms" },
  { slug: "dropbox", name: "Dropbox", category: "Data & Forms" },
  { slug: "box", name: "Box", category: "Data & Forms" },
  { slug: "typeform", name: "Typeform", category: "Data & Forms" },
  { slug: "googleforms", name: "Google Forms", category: "Data & Forms" },
  { slug: "calendly", name: "Calendly", category: "Data & Forms" },
  { slug: "googletasks", name: "Google Tasks", category: "Data & Forms" },
];

export const LAUNCH_INTEGRATION_COUNT = LAUNCH_INTEGRATIONS.length;

export function normalizeLaunchSlug(value: string): string {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function getLaunchIntegration(slug: string): LaunchIntegration | undefined {
  const normalized = normalizeLaunchSlug(slug);
  return LAUNCH_INTEGRATIONS.find((item) =>
    [item.slug, ...(item.aliases || [])].some(
      (candidate) => normalizeLaunchSlug(candidate) === normalized
    )
  );
}
