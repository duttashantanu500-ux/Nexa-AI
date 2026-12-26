/**
 * Batch 6 — Communication connector behaviour.
 * Messages, calls, invites and meetings use live provider schemas and explicit approval.
 */
type CommunicationProfile = {
  slug: string;
  aliases?: string[];
  name: string;
  rules: string;
};

const COMMUNICATION_PROFILES: CommunicationProfile[] = [
  { slug: "discord", name: "Discord", rules: "Require the exact server/guild and channel or existing thread. Drafting stays in chat; posting messages, replies, invites and moderation require approval. Never mass-DM, mass-invite, spam or change roles/permissions without exact target and explicit approval." },
  { slug: "telegram", name: "Telegram", rules: "Require the exact bot chat, group or channel ID. Never guess chat IDs or send unsolicited bulk broadcasts. Distinguish a private chat from a public channel; posting, replies, invites and moderation require approval." },
  { slug: "whatsapp", aliases: ["whatsappbusiness"], name: "WhatsApp Business", rules: "Use only the connected WhatsApp Business account. Require an exact E.164 recipient and explicit confirmation that the recipient opted in. Business-initiated messages may require an approved template; never invent template IDs or bypass provider messaging windows. No bulk broadcasts." },
  { slug: "twilio", name: "Twilio", rules: "SMS and voice actions require exact E.164 numbers and explicit recipient consent. Use only provider-returned sender or messaging-service identities. Calls, recordings and messages require approval; never initiate unsolicited calls/SMS or mass campaigns." },
  { slug: "zoom", name: "Zoom", rules: "Meeting creation/rescheduling requires exact title, start/end date-times with timezone and participants where applicable. Do not infer dates, invitees or recording settings. Recording must be explicitly requested with participant consent; meeting changes/deletes require exact meeting IDs." },
  { slug: "googlemeet", aliases: ["google_meet"], name: "Google Meet", rules: "Create Meet sessions through the connected calendar/meeting workflow only. Require exact title, start/end times, timezone and invitees. Never invent a meeting link or claim a session exists before provider confirmation." },
  { slug: "microsoftteams", name: "Microsoft Teams", rules: "Require exact team/channel/chat identity and thread context. Drafting stays in chat; sending messages, replies, invites, meeting creation and moderation require approval. Never mass-DM or guess channel IDs." },
  { slug: "sendgrid", name: "SendGrid", rules: "Transactional email requires exact recipient, verified sender, subject and body. Respect recipient consent and suppression lists; never send bulk campaigns or bypass unsubscribes. Drafting an email is not permission to send." },
  { slug: "mailgun", name: "Mailgun", rules: "Email sending requires exact recipient, verified sending domain/address, subject and body. Respect opt-in, suppression lists and provider limits; never send unsolicited bulk mail or guess a sender identity." },
  { slug: "resend", name: "Resend", rules: "Email sending requires exact recipient, verified sender, subject and body. Respect recipient consent and suppression lists; never send bulk or unsolicited email. Drafting remains in chat until an explicit approved send action." },
];

export const COMMUNICATION_BATCH_SIX_SLUGS = COMMUNICATION_PROFILES.map((profile) => profile.slug);

function normalize(value: string): string {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function getCommunicationProfile(slug: string): CommunicationProfile | undefined {
  const key = normalize(slug);
  return COMMUNICATION_PROFILES.find((profile) =>
    [profile.slug, ...(profile.aliases || [])].some((candidate) => normalize(candidate) === key)
  );
}

export function isCommunicationConnector(slug: string): boolean {
  return Boolean(getCommunicationProfile(slug));
}

export function communicationConnectorPrompt(slug: string): string {
  const profile = getCommunicationProfile(slug);
  if (!profile) return "";
  return [
    profile.name + " workspace rules:",
    profile.rules,
    "Use this chat for drafting messages, email copy, meeting agendas and communication plans by default. Drafting is not permission to send, post, call, invite or schedule.",
    "For reads, use only live read-only tools from the selected connected account. For every send, message, call, invite, schedule, update, moderation or delete action, choose a matching live tool and build arguments only from its current input schema.",
    "Before every write, show the exact recipient/channel/chat/server/team, sender identity, subject/body, phone number, template, meeting title, participants, date-time/timezone and target IDs that are known. Ask for missing required values.",
    "Require explicit approval in Activity before sending emails/messages, making calls, inviting participants, scheduling meetings, posting to channels or changing/deleting communication resources.",
    "SMS, WhatsApp and voice calls require exact E.164 numbers and confirmed recipient consent. WhatsApp template IDs and provider messaging-window requirements must come from live provider data; never invent or bypass them.",
    "Email requires exact recipients, subject, body and a verified sender. Never bulk-send, contact suppressed/unsubscribed recipients, or send unsolicited campaigns.",
    "Local attachments in this chat are temporary references for analysis only. Do not claim they were uploaded or attached to a message. If a provider action needs a file and no upload workflow exists, ask for a provider-supported public file URL.",
    "Never mass-DM, mass-invite, broadcast or retry non-idempotent sends automatically. Report success only after a verified provider response.",
  ].join(" ");
}

export type CommunicationAction = "read" | "send" | "message" | "call" | "schedule" | "invite" | "update" | "delete" | "unknown";

export function getCommunicationAction(text: string): CommunicationAction {
  const t = String(text || "").toLowerCase();
  if (/\b(draft|write|compose|prepare)\b/.test(t) && /\b(reply|email|message|post)\b/.test(t) && !/\b(send|forward|publish)\b/.test(t)) return "unknown";
  const explicit = /\b(send|forward|reply|post|dial|invite|schedule|create|book|update|edit|modify|delete|remove|cancel|reschedule|join|start)\b/.test(t) || /^\s*(?:please\s+)?call\b/.test(t);
  if (!explicit && /\b(draft|write|compose|prepare|outline|summarize|brainstorm|review|explain|suggest|plan)\b/.test(t)) return "unknown";
  if (/\b(schedule|create|book|reschedule)\b/.test(t) && /\b(meeting|zoom|meet|calendar|appointment|session|call)\b/.test(t)) return "schedule";
  if (/\b(call|dial|phone|voice call)\b/.test(t)) return "call";
  if (/\b(invite|add participant|add attendee)\b/.test(t)) return "invite";
  if (/\b(delete|remove|cancel|end meeting)\b/.test(t)) return "delete";
  if (/\b(update|edit|modify|reschedule)\b/.test(t)) return "update";
  if (/\b(send|forward|reply)\b/.test(t) && /\b(email|mail|sendgrid|mailgun|resend|subject)\b/.test(t)) return "send";
  if (/\b(send|post|message|reply)\b/.test(t)) return "message";
  if (/\b(list|show|get|fetch|read|search|find|inspect|check|review|view|status|history|messages?|emails?|meetings?|calls?|recordings?|channels?|chats?)\b/.test(t)) return "read";
  return "unknown";
}

function schemaFrom(tool: { parameters?: unknown }): { properties: Record<string, unknown>; required: string[] } {
  const root = tool.parameters && typeof tool.parameters === "object"
    ? tool.parameters as Record<string, unknown>
    : {};
  const nested = root.schema && typeof root.schema === "object"
    ? root.schema as Record<string, unknown>
    : root;
  const properties = nested.properties && typeof nested.properties === "object"
    ? nested.properties as Record<string, unknown>
    : {};
  return {
    properties,
    required: Array.isArray(nested.required) ? nested.required.map(String) : [],
  };
}

export function scoreCommunicationTool(
  toolkit: string,
  text: string,
  tool: { slug: string; name: string; description?: string }
): number {
  if (!isCommunicationConnector(toolkit)) return -100;
  const action = getCommunicationAction(text);
  if (action === "unknown") return -100;
  const blob = (tool.slug + " " + tool.name + " " + (tool.description || "")).toLowerCase();
  if (/\b(delete|remove|send|post|message|call|invite|create|schedule|update|modify|write)\b/i.test(blob) && action === "read") return -100;
  const patterns: Record<Exclude<CommunicationAction, "unknown">, RegExp> = {
    read: /\b(list|get|fetch|search|find|read|inspect|view|status|history|messages?|emails?|meetings?|calls?|recordings?|channels?|chats?)\b/i,
    send: /\b(send|email|mail|forward|reply|message)\b/i,
    message: /\b(send|post|message|chat|channel|sms|whatsapp|telegram|discord|teams)\b/i,
    call: /\b(call|dial|voice|phone)\b/i,
    schedule: /\b(create|schedule|book|meeting|zoom|meet|calendar|appointment)\b/i,
    invite: /\b(invite|participant|attendee|add member)\b/i,
    update: /\b(update|edit|modify|reschedule)\b/i,
    delete: /\b(delete|remove|cancel|end meeting)\b/i,
  };
  let score = patterns[action].test(blob) ? 40 : -30;
  if (action === "read" && /\b(list|get|fetch|search|history|status)\b/i.test(blob)) score += 15;
  if (action === "send" && /\b(send|email|mail|forward|reply)\b/i.test(blob)) score += 15;
  if (action === "message" && /\b(send|post|message|chat|sms|whatsapp|telegram|discord|teams)\b/i.test(blob)) score += 15;
  if (action === "call" && /\b(call|dial|voice|phone)\b/i.test(blob)) score += 15;
  if (action === "schedule" && /\b(create|schedule|book|meeting|calendar)\b/i.test(blob)) score += 15;
  if (action === "invite" && /\b(invite|participant|attendee)\b/i.test(blob)) score += 15;
  if (action === "update" && /\b(update|edit|modify|reschedule)\b/i.test(blob)) score += 15;
  if (action === "delete" && /\b(delete|remove|cancel)\b/i.test(blob)) score += 15;
  return score;
}

export function buildCommunicationToolArgs(
  text: string,
  tool: { parameters?: unknown },
  toolkit = ""
): { args: Record<string, unknown>; missingRequired: string[]; schemaAvailable: boolean } {
  const schema = schemaFrom(tool);
  const args: Record<string, unknown> = {};
  const missingRequired: string[] = [];
  const labelled = (label: string) => {
    const pattern = label.split(" ").join("[_\\s-]+");
    const quoted = text.match(new RegExp("\\b" + pattern + "\\s*[:=]\\s*([\"'])([\\s\\S]*?)\\1", "i"))?.[2]?.trim();
    return quoted || text.match(new RegExp("\\b" + pattern + "\\s*[:=]\\s*([^\\n;]+)", "i"))?.[1]?.trim() || "";
  };
  const exactId = (label: string) => {
    const pattern = label.split(" ").join("[_\\s-]+");
    return text.match(new RegExp("\\b" + pattern + "\\s*(?:id|key)?\\s*[:#=]\\s*([A-Za-z0-9:_-]{2,120})", "i"))?.[1] || "";
  };
  const email = text.match(/\b(?:to|recipient|with)\s*[:=]?\s*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i)?.[1] || labelled("to");
  const phone = text.match(/\b(?:to|recipient|phone|number)\s*[:=]?\s*(\+[1-9]\d{7,14})\b/i)?.[1] || labelled("phone number") || labelled("to number");
  const subject = labelled("subject");
  const body = labelled("body") || labelled("message") || labelled("text") || labelled("content");
  const title = labelled("title") || labelled("meeting title") || labelled("topic");
  const start = labelled("start") || labelled("start time") || labelled("start datetime");
  const end = labelled("end") || labelled("end time") || labelled("end datetime");
  const timezone = labelled("timezone") || labelled("time zone");
  const channelId = exactId("channel id");
  const serverId = exactId("server id") || exactId("guild id");
  const teamId = exactId("team id");
  const groupId = exactId("group id");
  const chatId = exactId("chat id");
  const calendarId = exactId("calendar id");
  const hostId = exactId("host id");
  const templateId = exactId("template id");
  const conversationId = exactId("conversation id") || exactId("chat id") || exactId("thread id");
  const explicitUrl = text.match(/\b(?:file|attachment|media) url\s*[:=]\s*(https?:\/\/[^\s"'<>]+)/i)?.[1] || "";

  for (const key of Object.keys(schema.properties)) {
    const k = key.toLowerCase();
    if (/^(to|to_email|recipient|recipient_email|email|email_address|to_address)$/.test(k) && email) args[key] = email;
    else if (/^(to|recipient|to_number|phone|phone_number|to_phone|recipient_phone)$/.test(k) && phone) args[key] = phone;
    else if (/^(channel|channel_id)$/.test(k) && channelId) args[key] = channelId;
    else if (k === "guild_id" && serverId) args[key] = serverId;
    else if (k === "server_id" && serverId) args[key] = serverId;
    else if (k === "team_id" && teamId) args[key] = teamId;
    else if (k === "group_id" && groupId) args[key] = groupId;
    else if (k === "chat_id" && chatId) args[key] = chatId;
    else if (k === "calendar_id" && calendarId) args[key] = calendarId;
    else if (k === "host_id" && hostId) args[key] = hostId;
    else if (/^(subject|subject_line)$/.test(k) && subject) args[key] = subject.slice(0, 300);
    else if (/^(body|message|text|content|description)$/.test(k) && body) args[key] = body.slice(0, 10000);
    else if (/^(title|topic|meeting_title|name)$/.test(k) && title) args[key] = title.slice(0, 300);
    else if (/^(start|start_time|start_datetime|start_date_time)$/.test(k) && start) args[key] = start;
    else if (/^(end|end_time|end_datetime|end_date_time)$/.test(k) && end) args[key] = end;
    else if (/^(timezone|time_zone|time_zone_id)$/.test(k) && timezone) args[key] = timezone;
    else if (/^(file_url|attachment_url|media_url|url)$/.test(k) && explicitUrl) args[key] = explicitUrl.slice(0, 2000);
    else if (/^(template_id|content_template_id)$/.test(k) && templateId) args[key] = templateId;
    else if (/^(message_id|thread_id|thread_ts|chat_id|conversation_id|channel_id|guild_id|server_id|team_id|meeting_id|calendar_id|host_id|call_id|recording_id|user_id|participant_id|attendee_id|messaging_service_sid)$/.test(k)) {
      const value = exactId(k.replace(/_/g, " "));
      if (value) args[key] = value;
    } else if (/^(limit|max_results|page_size|per_page)$/.test(k)) args[key] = 10;
  }

  const action = getCommunicationAction(text);
  if (action === "send") {
    if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(email)) missingRequired.push("the exact recipient email address");
    if (!subject) missingRequired.push("the exact email subject");
    if (!body) missingRequired.push("the exact email body");
    if (["sendgrid", "mailgun", "resend"].includes(normalize(toolkit))) {
      missingRequired.push("provider-verified sender identity from the connected account; prompt-supplied from addresses are not proof");
    }
  }
  if (action === "message") {
    if (["whatsapp", "whatsappbusiness", "twilio"].includes(normalize(toolkit)) || /\b(whatsapp|twilio|sms|phone|text message)\b/i.test(text)) {
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) missingRequired.push("the exact recipient phone number in E.164 format");
      missingRequired.push("provider-verified recipient consent status read from the connected provider; prompt text is not proof of opt-in");
      if (/whatsapp/i.test(text) && !templateId && !conversationId) missingRequired.push("an approved WhatsApp template ID or existing conversation ID");
    } else if (normalize(toolkit) === "discord") {
      if (!serverId) missingRequired.push("the exact Discord server/guild ID");
      if (!channelId) missingRequired.push("the exact Discord channel ID; channel names are not accepted");
    } else if (["telegram", "telegrambot"].includes(normalize(toolkit))) {
      if (!chatId && !groupId && !channelId) missingRequired.push("the exact Telegram bot chat, group or channel ID");
    } else if (["microsoftteams", "teams"].includes(normalize(toolkit))) {
      if (!teamId) missingRequired.push("the exact Microsoft Teams team ID");
      if (!channelId) missingRequired.push("the exact Microsoft Teams channel ID");
      if (/\bthread\b/i.test(text) && !conversationId) missingRequired.push("the exact Teams thread ID");
    } else if (!channelId && !conversationId) {
      missingRequired.push("the exact channel/chat/thread ID; display names are not accepted");
    }
    if (!body) missingRequired.push("the exact message text");
  }
  if (action === "call") {
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) missingRequired.push("the exact phone number in E.164 format");
    missingRequired.push("provider-verified recipient consent status read from the connected provider; prompt text is not proof of consent");
  }
  if (action === "schedule") {
    if (!title) missingRequired.push("the exact meeting title");
    if (!start || !end) missingRequired.push("exact start and end date-times");
    if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(start) || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(end)) {
      if (!timezone) missingRequired.push("the meeting timezone");
    }
    if (normalize(toolkit) === "googlemeet" && !calendarId) {
      missingRequired.push("the exact Google Calendar ID for the meeting-provider route");
    }
    if (normalize(toolkit) === "zoom" && !hostId && !exactId("user id")) {
      missingRequired.push("the exact Zoom host/user ID for the meeting-provider route");
    }
    if (/\b(with|attendees?|participants?|invite)\b/i.test(text) && !email && !exactId("participant id") && !exactId("user id")) {
      missingRequired.push("the exact requested meeting participant email address or provider user ID");
    }
  }
  if (action === "invite" && !email && !exactId("user id") && !exactId("participant id")) {
    missingRequired.push("the exact invitee email address or user ID");
  }
  if (["update", "delete"].includes(action) && !/\b(?:meeting|call|message|thread|channel|chat|recording|participant)\s*(?:id)?\s*[:#=]\s*[A-Za-z0-9:_-]{2,120}/i.test(text)) {
    missingRequired.push("the exact meeting/message/channel/resource ID to change");
  }
  if (/\b(bulk|mass|broadcast|everyone|all contacts|all members|all users)\b/i.test(text)) {
    missingRequired.push("bulk messaging/invites are not supported; specify one recipient or channel");
  }
  if (/\b(?:attach|attachment)\b/i.test(text) || /\[Temporary attachments/i.test(text)) {
    if (!explicitUrl && action !== "read") missingRequired.push("a provider-supported public file URL (local attachments have not been uploaded)");
  }
  missingRequired.push(...schema.required.filter((key) => args[key] === undefined));
  return { args, missingRequired: [...new Set(missingRequired)], schemaAvailable: Object.keys(schema.properties).length > 0 };
}
