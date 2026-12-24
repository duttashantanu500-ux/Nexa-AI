/**
 * Fill missing tool arguments from natural language + live connected data.
 * Never invents secrets; only resolves channels, pages, emails, subjects, bodies.
 */

import {
  listUserAccounts,
  isFullyConnected,
} from "@/lib/composio/accounts";
import { executeComposioTool } from "@/lib/composio/client";
import { getLaunchIntegration } from "@/lib/composio/launchIntegrations";

export type ArgContext = {
  userId: string;
  toolkit: string;
  toolSlug: string;
  message?: string;
  args?: Record<string, unknown>;
};

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/** Extract #channel or "in general" style mentions. */
export function extractChannelHint(text: string): string {
  const t = text || "";
  const hash = t.match(/#([a-zA-Z0-9_-]{2,80})/);
  if (hash) return hash[1];
  const named = t.match(
    /\b(?:in|to|on)\s+(?:channel\s+)?["']?([a-zA-Z0-9_-]{2,80})["']?/i
  );
  if (named && !/^(slack|gmail|notion|the|a|an)$/i.test(named[1])) {
    return named[1];
  }
  return "";
}

/** Extract email addresses. */
export function extractEmails(text: string): string[] {
  const m = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
  return m ? Array.from(new Set(m)) : [];
}

/** Body after "saying" / "message" / send X to … patterns. */
export function extractMessageBody(text: string): string {
  const t = (text || "").trim();
  if (!t) return "";

  const patterns = [
    // send hello to #general / post update in channel
    /\b(?:send|post)\s+(.+?)\s+(?:to|on|in)\s+(?:#|[a-zA-Z0-9@])/i,
    /\b(?:saying|message|text|body|content)\s*[:：]\s*["']?(.+?)["']?\s*$/i,
    /\b(?:say|post|send)\s+["'](.+?)["']/i,
    /:\s*["'](.+?)["']\s*$/i,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m?.[1] && m[1].trim().length > 0) {
      let body = m[1].trim();
      // drop trailing app names
      body = body
        .replace(/\s+\b(on|via|using)\s+(slack|gmail|notion|email)\b.*$/i, "")
        .trim();
      if (body.length > 0 && body.length < 2000) return body;
    }
  }

  // email: send … to user@x.com — body is middle if present
  const emailBody = t.match(
    /\b(?:send|email|compose)\s+(.+?)\s+to\s+[a-zA-Z0-9._%+-]+@/i
  );
  if (emailBody?.[1]) {
    const b = emailBody[1].trim();
    if (b.length > 1 && !/^an?\s+email$/i.test(b)) return b;
  }

  return "";
}

export function extractSubject(text: string): string {
  const m = text.match(/\bsubject\s*[:：]\s*["']?([^"'\n]+)["']?/i);
  return m?.[1]?.trim() || "";
}

function digChannels(data: any): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  const walk = (node: any) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== "object") return;
    const id = str(node.id || node.channel_id || node.channelId);
    const name = str(
      node.name || node.channel || node.channel_name || node.channelName
    ).replace(/^#/, "");
    if (id && name) out.push({ id, name });
    for (const v of Object.values(node)) {
      if (v && typeof v === "object") walk(v);
    }
  };
  walk(data);
  const seen = new Set<string>();
  return out.filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
}

async function resolveSlackChannel(
  userId: string,
  accountId: string,
  hint: string
): Promise<string> {
  const result = await executeComposioTool({
    toolSlug: "SLACK_LIST_CHANNELS",
    userId,
    arguments: {},
    connectedAccountId: accountId,
  });
  if (!result.ok) return hint ? `#${hint}` : "";
  const channels = digChannels(result.data);
  if (!channels.length) return hint ? `#${hint}` : "";
  if (hint) {
    const h = hint.toLowerCase();
    const hit =
      channels.find((c) => c.name.toLowerCase() === h) ||
      channels.find((c) => c.name.toLowerCase().includes(h));
    if (hit) return hit.id || hit.name;
  }
  const preferred =
    channels.find((c) => /^(general|random|chat)$/i.test(c.name)) ||
    channels[0];
  return preferred?.id || preferred?.name || "";
}

async function resolveNotionParent(
  userId: string,
  accountId: string
): Promise<string> {
  const result = await executeComposioTool({
    toolSlug: "NOTION_SEARCH",
    userId,
    arguments: { query: "" },
    connectedAccountId: accountId,
  });
  if (!result.ok) return "";
  const dig = (node: any): string => {
    if (!node) return "";
    if (Array.isArray(node)) {
      for (const x of node) {
        const id = dig(x);
        if (id) return id;
      }
      return "";
    }
    if (typeof node !== "object") return "";
    const id = str(node.id || node.page_id || node.pageId);
    const obj = str(node.object || node.type);
    if (id && (!obj || /page/i.test(obj))) return id;
    for (const v of Object.values(node)) {
      if (v && typeof v === "object") {
        const found = dig(v);
        if (found) return found;
      }
    }
    return "";
  };
  return dig(result.data);
}

/**
 * Enrich args for a tool call. Safe to call before every execute.
 */
export async function resolveToolArgs(
  ctx: ArgContext
): Promise<{
  args: Record<string, unknown>;
  notes: string[];
}> {
  const notes: string[] = [];
  const args: Record<string, unknown> = { ...(ctx.args || {}) };
  const message = ctx.message || "";
  const slug = (ctx.toolSlug || "").toUpperCase();
  const toolkit = (ctx.toolkit || "").toLowerCase();

  const accounts = await listUserAccounts(ctx.userId);
  const requestedToolkit = getLaunchIntegration(toolkit)?.slug || toolkit;
  const match = accounts.find(
    (a) =>
      isFullyConnected(a.status, a.isDisabled) &&
      (getLaunchIntegration(String(a.toolkit || ""))?.slug || String(a.toolkit || "").toLowerCase()) === requestedToolkit
  );

  // Prefer resolving channel when only a name was prefilled (e.g. plan args)
  if (/SLACK/i.test(slug) && match) {
    const existing = str(args.channel || args.channel_id || args.channelId);
    const looksLikeName =
      existing && !existing.startsWith("C") && !existing.startsWith("#");
    if (!existing || looksLikeName) {
      const hint = extractChannelHint(message) || existing.replace(/^#/, "");
      try {
        const channel = await resolveSlackChannel(
          ctx.userId,
          match.id,
          hint
        );
        if (channel) {
          args.channel = channel;
          args.channel_id = channel;
          notes.push(
            hint
              ? `Resolved channel matching “${hint}”`
              : "Picked a default Slack channel"
          );
        }
      } catch {
        if (hint) {
          args.channel = `#${hint}`;
          notes.push(`Using #${hint} as channel name`);
        }
      }
    }
  }

  // --- Message body / subject for mail & chat ---
  if (!str(args.text) && !str(args.message) && !str(args.body) && !str(args.content)) {
    const body = extractMessageBody(message);
    if (body) {
      args.text = body;
      args.message = body;
      args.body = body;
      args.content = body;
      notes.push("Filled message body from your text");
    }
  }
  if (!str(args.subject)) {
    const sub = extractSubject(message);
    if (sub) {
      args.subject = sub;
      notes.push("Filled subject from your text");
    } else if (/SEND|EMAIL|MAIL/i.test(slug) && str(args.body || args.text)) {
      args.subject = "Message from Nexa";
      notes.push("Used default subject");
    }
  }

  // --- Email recipients ---
  if (
    /GMAIL|OUTLOOK|EMAIL|MAIL/i.test(slug) &&
    !str(args.recipient_email) &&
    !str(args.to) &&
    !str(args.email)
  ) {
    const emails = extractEmails(message);
    if (emails[0]) {
      args.recipient_email = emails[0];
      args.to = emails[0];
      args.email = emails[0];
      notes.push(`Recipient ${emails[0]}`);
    }
  }

  // --- Notion parent ---
  if (/NOTION/i.test(slug) && /CREATE|PAGE/i.test(slug) && match) {
    if (!str(args.parent_id) && !str(args.parentId) && !str(args.parent)) {
      try {
        const parent = await resolveNotionParent(ctx.userId, match.id);
        if (parent) {
          args.parent_id = parent;
          args.parentId = parent;
          notes.push("Picked a Notion parent page from your workspace");
        }
      } catch {
        /* */
      }
    }
    if (!str(args.title)) {
      args.title =
        extractSubject(message) ||
        extractMessageBody(message).slice(0, 60) ||
        message.slice(0, 60) ||
        "Note from Nexa";
      notes.push("Filled page title");
    }
  }

  if (/GMAIL_FETCH/i.test(slug) && args.max_results == null) {
    args.max_results = 10;
  }

  // Instagram reads always use the connected Business/Creator account identity.
  if (toolkit === "instagram") {
    const instagramObjectId = message.match(/([0-9]{8,30})/)?.[1] || "";
    if (/INSTAGRAM_LIST_ALL_MESSAGES/i.test(slug) && !str(args.conversation_id)) {
      const conversationId =
        message.match(/conversation(?:\\s+id)?\\s*[:#]?\\s*([A-Za-z0-9:_-]{5,})/i)?.[1] ||
        instagramObjectId;
      if (conversationId) {
        args.conversation_id = conversationId;
        notes.push("Used the Instagram conversation ID from your message");
      }
    }
    if (
      /INSTAGRAM_GET_IG_MEDIA_COMMENTS|INSTAGRAM_POST_IG_MEDIA_COMMENTS/i.test(slug) &&
      !str(args.ig_media_id) &&
      instagramObjectId
    ) {
      args.ig_media_id = instagramObjectId;
      notes.push("Used the Instagram media ID from your message");
    }
    if (
      /INSTAGRAM_GET_IG_MEDIA_INSIGHTS/i.test(slug) &&
      !str(args.ig_media_id) &&
      instagramObjectId
    ) {
      args.ig_media_id = instagramObjectId;
      args.metric = str(args.metric) || "reach,likes,comments,saved";
      notes.push("Used the Instagram media ID from your message");
    }
    if (/INSTAGRAM_GET_IG_USER_MEDIA|INSTAGRAM_GET_USER_MEDIA/i.test(slug)) {
      args.ig_user_id = str(args.ig_user_id) || "me";
      args.fields = str(args.fields) ||
        "id,media_type,media_url,permalink,caption,timestamp,like_count,comments_count";
      if (args.limit == null) args.limit = 10;
    }
    if (/INSTAGRAM_GET_USER_INFO/i.test(slug)) {
      args.ig_user_id = str(args.ig_user_id) || "me";
    }
    if (/INSTAGRAM_GET_USER_INSIGHTS/i.test(slug)) {
      args.ig_user_id = str(args.ig_user_id) || "me";
      args.metric = str(args.metric) || "reach,profile_views";
      args.period = str(args.period) || "day";
    }
    if (/INSTAGRAM_GET_IG_USER_CONTENT_PUBLISHING_LIMIT/i.test(slug)) {
      args.ig_user_id = str(args.ig_user_id) || "me";
    }
  }

  return { args, notes };
}

/**
 * User already stated a write in the same message → treat as confirmation.
 * e.g. "send hello to #general on slack"
 */
export function messageImpliesWriteConfirmation(text: string): boolean {
  const t = (text || "").trim();
  if (!t) return false;
  if (!/\b(send|post|create|publish|compose|write|invite|delete|remove|update)\b/i.test(t))
    return false;
  if (
    extractEmails(t).length ||
    extractChannelHint(t) ||
    extractMessageBody(t).length > 0 ||
    /\b(to|into|on|in|subject)\b/i.test(t)
  ) {
    return true;
  }
  return false;
}
