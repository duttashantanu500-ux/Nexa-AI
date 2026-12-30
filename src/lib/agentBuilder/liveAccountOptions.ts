/**
 * Live account targets for AI Employee builder/chat.
 * Only read-only discovery calls are made; all IDs come from the connected account.
 */
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import { executeComposioTool } from "@/lib/composio/client";

export type LiveOption = { id: string; label: string; meta?: string };
export type LiveAccountOptions = {
  notionPages: LiveOption[];
  slackChannels: LiveOption[];
  bufferChannels: LiveOption[];
  hubspotContacts: LiveOption[];
  hubspotDeals: LiveOption[];
  errors: Partial<Record<string, string>>;
};

function emptyOptions(): LiveAccountOptions {
  return { notionPages: [], slackChannels: [], bufferChannels: [], hubspotContacts: [], hubspotDeals: [], errors: {} };
}

function collectOptions(data: unknown, kind: "page" | "channel"): LiveOption[] {
  const found: LiveOption[] = [];
  const seen = new Set<string>();
  const visit = (value: unknown): void => {
    if (!value) return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (typeof value !== "object") return;
    const row = value as Record<string, unknown>;
    const objectType = String(row.object || row.type || "").toLowerCase();
    const id = String(row.id || row.page_id || row.pageId || row.channel_id || row.channelId || "").trim();
    const rawName = row.name || row.title || row.display_name || row.displayName;
    const label = Array.isArray(rawName)
      ? rawName.map((part: any) => typeof part === "string" ? part : String(part?.plain_text || part?.text?.content || "")).join("").trim()
      : String(rawName || "").trim();
    const isKind = kind === "page"
      ? (!objectType || /page|database/.test(objectType))
      : (!objectType || /channel|conversation/.test(objectType));
    if (id && label && isKind && !seen.has(id)) {
      seen.add(id);
      found.push({ id, label: kind === "channel" && !label.startsWith("#") ? "#" + label : label });
    }
    Object.values(row).forEach((child) => {
      if (child && typeof child === "object") visit(child);
    });
  };
  visit(data);
  return found.slice(0, 50);
}

async function readTargets(userId: string, toolkit: string, toolSlug: string): Promise<LiveOption[]> {
  const accounts = await listUserAccounts(userId, 6_000);
  const account = accounts.find((item) =>
    isFullyConnected(item.status, item.isDisabled) &&
    String(item.toolkit || "").toLowerCase() === toolkit
  );
  if (!account) return [];
  const result = await executeComposioTool({
    toolSlug,
    userId,
    connectedAccountId: account.id,
    arguments: toolkit === "notion" ? { query: "" } : {},
    timeoutMs: 6_000,
  });
  if (!result.ok) throw new Error("Could not load targets from the connected app.");
  return collectOptions(result.data, toolkit === "notion" ? "page" : "channel");
}

export async function loadLiveAccountOptions(userId: string): Promise<LiveAccountOptions> {
  const options = emptyOptions();
  if (!userId) return options;
  const jobs = await Promise.allSettled([
    readTargets(userId, "notion", "NOTION_SEARCH"),
    readTargets(userId, "slack", "SLACK_LIST_CHANNELS"),
  ]);
  if (jobs[0].status === "fulfilled") options.notionPages = jobs[0].value;
  else options.errors.notion = "Notion targets could not be loaded.";
  if (jobs[1].status === "fulfilled") options.slackChannels = jobs[1].value;
  else options.errors.slack = "Slack channels could not be loaded.";
  return options;
}

export function formatLiveOptionsForPrompt(opts: LiveAccountOptions): string {
  const lines = ["LIVE ACCOUNT TARGETS — use only these real IDs; never invent a page or channel."];
  if (opts.notionPages.length) lines.push("Notion pages: " + opts.notionPages.map((p) => `${p.label} [${p.id}]`).join("; "));
  if (opts.slackChannels.length) lines.push("Slack channels: " + opts.slackChannels.map((c) => `${c.label} [${c.id}]`).join("; "));
  if (!opts.notionPages.length && !opts.slackChannels.length) {
    lines.push("No Notion pages or Slack channels were returned. Ask the user to name/select a target; do not invent IDs.");
  }
  return lines.join("\n");
}
