/**
 * Batch 3 — Social Media connector behaviour.
 * Provider action names and input fields are selected from live Composio metadata.
 * Local media is reference-only unless a dedicated provider upload workflow exists.
 */
type SocialProfile = {
  slug: string;
  aliases?: string[];
  name: string;
  rules: string;
};

const SOCIAL_PROFILES: SocialProfile[] = [
  { slug: "instagram", name: "Instagram", rules: "Use the existing Instagram Business/Creator workflow. Feed photo publishing is approval-gated and uses staged JPEG media; Reels, Stories and carousels remain blocked until dedicated workflows exist. Respect comment permissions and DM conversation/messaging-window restrictions." },
  { slug: "facebook", aliases: ["facebook_pages"], name: "Facebook Pages", rules: "Operate only on Pages available to the connected account, never assume personal-profile posting. Confirm the exact Page and audience; use only provider-returned page IDs. Keep posts, comments, replies and moderation actions approval-gated." },
  { slug: "linkedin", name: "LinkedIn", rules: "Distinguish personal member posts from organization-page posts. Require an exact organization identity when posting as a company. Never automate mass connection invitations, scrape private member data, or send unsolicited bulk messages. Use provider-returned IDs for comments and replies." },
  { slug: "twitter", aliases: ["x"], name: "X", rules: "Respect the connected account's current character, media and rate limits as returned by the provider. Never automate spam, engagement manipulation or mass unsolicited replies. Use exact post IDs for replies, updates and deletes." },
  { slug: "tiktok", name: "TikTok", rules: "Respect account eligibility, content disclosure, privacy, music and publishing settings returned by the provider. Video publishing requires a verified upload/publish workflow; do not treat a local attachment as uploaded. Never bypass platform review or safety settings." },
  { slug: "youtube", name: "YouTube", rules: "Treat video upload, title/description changes, scheduling and comment moderation as separate approval-gated actions. Require explicit visibility/privacy and audience settings when the live schema requires them. Do not claim a video uploaded without provider confirmation." },
  { slug: "reddit", name: "Reddit", rules: "Respect each subreddit’s rules, flair and self-promotion policy. Require the exact subreddit and post/comment context. Never mass-post, vote-manipulate, scrape private communities or send unsolicited messages." },
  { slug: "pinterest", name: "Pinterest", rules: "Pins belong to specific boards. Require an exact board ID returned by a prior read or explicitly supplied by the user; never guess board IDs. Keep destination URLs and image URLs separate and preview them before approval." },
  { slug: "threads", name: "Threads", rules: "Use the connected Threads identity only. Respect provider text/media limits and conversation context; use exact post IDs for replies. Never publish or reply without explicit approval." },
  { slug: "buffer", name: "Buffer", rules: "Buffer can distribute to multiple channels. Never cross-post by default: list the exact destination channels, content variants and schedule/timezone in the preview. Require explicit approval for every scheduled or published destination; never infer a posting time." },
];

export const SOCIAL_BATCH_THREE_SLUGS = SOCIAL_PROFILES.map((profile) => profile.slug);

function normalize(value: string): string {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function getSocialProfile(slug: string): SocialProfile | undefined {
  const key = normalize(slug);
  return SOCIAL_PROFILES.find((profile) =>
    [profile.slug, ...(profile.aliases || [])].some((candidate) => normalize(candidate) === key)
  );
}

export function isSocialConnector(slug: string): boolean {
  return Boolean(getSocialProfile(slug));
}

export function socialConnectorPrompt(slug: string): string {
  const profile = getSocialProfile(slug);
  if (!profile) return "";
  return [
    profile.name + " workspace rules:",
    profile.rules,
    "Use this chat for content ideas, drafts, caption editing, calendars and review by default. Drafting a post is not permission to publish it.",
    "For reads, use only live read-only tools and the selected connected account. For every publish, schedule, comment, reply, message, moderation, update or delete action, select a matching live tool and build arguments only from its current input schema.",
    "Before every write, show the exact account/page/channel/subreddit/board, content, media URL, destination URL, audience/visibility, schedule/timezone and target post/comment ID when relevant. Require explicit approval in Activity before execution.",
    "Never invent account IDs, page IDs, board IDs, channel IDs, post IDs, comment IDs, subreddit names, privacy settings or provider limits. Ask for missing required values.",
    "Local attachments in this chat are temporary references for analysis only. Do not claim they were uploaded. If the provider action needs media and no dedicated upload workflow exists, require an explicit public media URL accepted by the live schema; do not publish a text-only substitute for a requested photo/video post.",
    "Never bulk-post, mass-message, manipulate engagement or retry a failed non-idempotent write automatically. Report success only after a verified provider response.",
  ].join(" ");
}

export type SocialAction = "read" | "post" | "schedule" | "comment" | "reply" | "message" | "moderate" | "update" | "delete" | "unknown";

export function getSocialAction(text: string): SocialAction {
  const t = String(text || "").toLowerCase();
  const draftIntent = /\b(draft|write|compose|brainstorm|ideas?|caption|calendar|outline|prepare)\b/.test(t);
  const explicitExternal = /\b(publish|share|send|schedule|upload|dm|delete|remove|moderate|hide|unhide|approve|reject|lock|unlock|report)\b/.test(t);
  if (draftIntent && !explicitExternal) return "unknown";
  const compoundExternal = /\b(publish|share|upload|schedule|queue|reply|respond|comment|dm|send|delete|remove|moderate|hide|unhide|approve|reject|lock|unlock|report|update|edit|modify|change)\b[\s\S]{0,100}\b(?:and|then)\b[\s\S]{0,100}\b(publish|share|upload|schedule|queue|reply|respond|comment|dm|send|delete|remove|moderate|hide|unhide|approve|reject|lock|unlock|report|update|edit|modify|change)\b/i.test(t);
  if (compoundExternal) return "unknown";
  if (/\b(delete|remove|erase|trash)\b/.test(t)) return "delete";
  if (/\b(moderate|hide|unhide|approve|reject|lock|unlock|report)\b/.test(t)) return "moderate";
  if (/\b(update|edit|modify|change)\b/.test(t)) return "update";
  if (/\b(reply|respond)\b/.test(t)) return "reply";
  if (/\b(comment)\b/.test(t)) return "comment";
  if (/\b(dm|direct message|send message)\b/.test(t)) return "message";
  if (/\b(schedule|queue)\b/.test(t)) return "schedule";
  if (/\b(publish|post|share|upload)\b/.test(t)) return "post";
  if (/\b(list|show|get|fetch|read|search|find|check|review|inspect|analytics|insights|metrics|followers|engagement)\b/.test(t)) return "read";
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

export function scoreSocialTool(
  toolkit: string,
  text: string,
  tool: { slug: string; name: string; description?: string }
): number {
  if (!isSocialConnector(toolkit)) return -100;
  const action = getSocialAction(text);
  if (action === "unknown") return -100;
  const blob = (tool.slug + " " + tool.name + " " + (tool.description || "")).toLowerCase();
  if (/\b(delete|remove|send|publish|post|create|update|comment|reply|message|schedule|upload|write|share)\b/i.test(blob) &&
      action === "read") return -100;
  const patterns: Record<Exclude<SocialAction, "unknown">, RegExp> = {
    read: /\b(list|get|fetch|search|find|read|retrieve|profile|analytics|insights|metrics|comments|posts|videos|pins|boards|channels|messages)\b/i,
    post: /\b(create|publish|post|share|upload|pin|video|tweet|thread)\b/i,
    schedule: /\b(schedule|queue|publish later|create scheduled)\b/i,
    comment: /\b(comment|create comment)\b/i,
    reply: /\b(reply|respond)\b/i,
    message: /\b(message|dm|direct message|send)\b/i,
    moderate: /\b(moderate|hide|unhide|approve|reject|lock|unlock|report|moderation)\b/i,
    update: /\b(update|edit|modify|change)\b/i,
    delete: /\b(delete|remove|erase|trash)\b/i,
  };
  let score = patterns[action].test(blob) ? 40 : -30;
  if (action === "read" && /\b(list|get|fetch|search|retrieve)\b/i.test(blob)) score += 15;
  if (action === "post" && /\b(create|publish|post|share|upload)\b/i.test(blob)) score += 15;
  if (action === "schedule" && /\b(schedule|queue)\b/i.test(blob)) score += 20;
  if (action === "comment" && /\b(comment)\b/i.test(blob)) score += 15;
  if (action === "reply" && /\b(reply|respond)\b/i.test(blob)) score += 15;
  if (action === "message" && /\b(message|dm|send)\b/i.test(blob)) score += 15;
  if (action === "moderate" && /\b(moderate|hide|unhide|approve|reject|lock|unlock|report)\b/i.test(blob)) score += 15;
  if (action === "update" && /\b(update|edit|modify)\b/i.test(blob)) score += 15;
  if (action === "delete" && /\b(delete|remove)\b/i.test(blob)) score += 15;
  const intent = text.toLowerCase();
  if (/linkedin/.test(toolkit) && /organization|company page/.test(intent) && /organization|page/.test(blob)) score += 10;
  if (/pinterest/.test(toolkit) && /board|pin/.test(intent) && /board|pin/.test(blob)) score += 10;
  if (/youtube/.test(toolkit) && /video|upload/.test(intent) && /video|upload/.test(blob)) score += 10;
  return score;
}

export function buildSocialToolArgs(
  text: string,
  tool: { parameters?: unknown },
  toolkit = ""
): { args: Record<string, unknown>; missingRequired: string[]; schemaAvailable: boolean } {
  const schema = schemaFrom(tool);
  const args: Record<string, unknown> = {};
  const missingRequired: string[] = [];
  const toolkitKey = String(toolkit || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const explicitUrlFor = (labels: string[]) => {
    for (const label of labels) {
      const pattern = label.split(" ").join("[_\\s-]+");
      const value = text.match(new RegExp("\\b" + pattern + "\\s*[:=]\\s*(https?://[^\\s\"'<>]+)", "i"))?.[1];
      if (value) return value;
    }
    return "";
  };
  const explicitId = (label: string) => {
    const escaped = label.split(" ").join("[_\\s-]+");
    return text.match(new RegExp("\\b" + escaped + "\\s*(?:id)?\\s*[:#=]\\s*([A-Za-z0-9:_-]{3,120})", "i"))?.[1] || "";
  };
  const body = text.match(/(?:caption|post text|post body|message|comment|text|content|body|description)\s*[:=]\s*["“]?([\s\S]{3,5000}?)["”]?\s*$/i)?.[1]?.trim() ||
    text.match(/\b(?:saying|with text)\s+["“]?([\s\S]{3,5000}?)["”]?\s*$/i)?.[1]?.trim() ||
    text.match(/\b(?:publish|post|share|schedule|comment|reply|send)\b[^:\n]*:\s*([\s\S]{3,5000})$/i)?.[1]?.trim() || "";
  const title = text.match(/\btitle\s*[:=]\s*["']?([^,\n;]+)["']?/i)?.[1]?.trim() || "";
  const subreddit = text.match(/\br\/([A-Za-z0-9_]{2,40})\b/i)?.[1] || text.match(/\bsubreddit\s*[:=]\s*([A-Za-z0-9_]{2,40})/i)?.[1] || "";
  const schedule = text.match(/\b(?:at|for|scheduled(?:\s+at)?)\s+(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2}))\b/i)?.[1] || "";

  for (const key of Object.keys(schema.properties)) {
    const k = key.toLowerCase();
    if (/^(text|content|body|message|caption|description|comment_text|post_text)$/.test(k) && body) args[key] = body.slice(0, 5000);
    else if (/^(title|subject)$/.test(k) && title) args[key] = title.slice(0, 300);
    else if (/^(subreddit|community|community_name)$/.test(k) && subreddit) args[key] = subreddit;
    else if (/^(scheduled_at|publish_at|schedule_at|scheduled_time|publish_time)$/.test(k) && schedule) args[key] = schedule;
    else if (/^(image_url|media_url)$/.test(k)) {
      const value = explicitUrlFor(["image url", "media url"]);
      if (value) args[key] = value.slice(0, 2000);
    } else if (/^video_url$/.test(k)) {
      const value = explicitUrlFor(["video url", "media url"]);
      if (value) args[key] = value.slice(0, 2000);
    } else if (/^(destination_url|target_url|external_url|link)$/.test(k)) {
      const value = explicitUrlFor(["destination url", "target url", "link"]);
      if (value) args[key] = value.slice(0, 2000);
    } else if (/^url$/.test(k)) {
      const value = explicitUrlFor(["url"]);
      if (value) args[key] = value.slice(0, 2000);
    }
    else if (/^(post_id|tweet_id|thread_id|video_id|pin_id|comment_id|message_id|board_id|page_id|organization_id|channel_id|account_id|instagram_user_id|ig_user_id|facebook_page_id|media_id|recipient_id|user_id)$/.test(k)) {
      const label = k.replace(/_/g, " ");
      const value = explicitId(label);
      if (value) args[key] = value;
    } else if (/^(limit|page_size|max_results|count)$/.test(k)) args[key] = 10;
    else if (/^(visibility|privacy|privacy_status|audience)$/.test(k)) {
      const value = text.match(/\b(?:visibility|privacy|audience)\s*[:=]\s*([A-Za-z_-]+)/i)?.[1];
      if (value) args[key] = value.toLowerCase();
    } else if (/^(action|moderation_action|status|state)$/.test(k)) {
      const value = text.match(/\b(hide|unhide|approve|reject|lock|unlock|remove|report)\b/i)?.[1];
      if (value) args[key] = value.toLowerCase();
    }
  }

  const action = getSocialAction(text);
  if (action === "post" || action === "schedule") {
    const hasBodyField = Object.keys(schema.properties).some((key) => /^(text|content|body|message|caption|description|comment_text|post_text)$/i.test(key));
    if (!hasBodyField) missingRequired.push("a provider tool schema with an explicit post text/caption/content field");
    else if (!Object.keys(args).some((key) => /^(text|content|body|message|caption|description|comment_text|post_text)$/i.test(key))) {
      missingRequired.push("the exact post text or caption");
    }
    const destinationChecks: Record<string, { labels: string[]; message: string }> = {
      instagram: { labels: ["account id", "page id", "instagram user id", "ig user id"], message: "the exact Instagram account/page ID for this destination" },
      facebook: { labels: ["page id", "facebook page id"], message: "the exact Facebook Page ID for this destination" },
      linkedin: { labels: ["organization id", "user id"], message: "the exact LinkedIn organization or member ID for this destination" },
      youtube: { labels: ["channel id"], message: "the exact YouTube channel ID for this destination" },
      pinterest: { labels: ["board id"], message: "the exact Pinterest board ID for this destination" },
      tiktok: { labels: ["account id", "user id"], message: "the exact TikTok account/user ID for this destination" },
      twitter: { labels: ["account id", "user id"], message: "the exact X/Twitter account/user ID for this destination" },
      x: { labels: ["account id", "user id"], message: "the exact X/Twitter account/user ID for this destination" },
    };
    const destination = destinationChecks[toolkitKey];
    if (destination && !destination.labels.some((label) => explicitId(label))) {
      missingRequired.push(destination.message);
    }
    if (/\b(photo|image|picture|video|clip|reel|short)\b/i.test(text) || /\[Temporary attachments/i.test(text)) {
      const hasMediaUrl = Object.keys(args).some((key) => /^(media_url|image_url|video_url|url)$/i.test(key));
      if (!hasMediaUrl) missingRequired.push("a public media URL accepted by this provider (local attachments have not been uploaded)");
    }
  }
  if (["comment", "reply", "message"].includes(action)) {
    const hasBodyField = Object.keys(schema.properties).some((key) =>
      /^(text|content|body|message|caption|description|comment_text|post_text)$/i.test(key)
    );
    const hasBodyValue = Object.keys(args).some((key) =>
      /^(text|content|body|message|caption|description|comment_text|post_text)$/i.test(key)
    );
    if (!hasBodyField) missingRequired.push("a provider tool schema with an explicit message/comment/reply text field");
    else if (!hasBodyValue) missingRequired.push("the exact text to send");
  }
  if ((action === "comment" || action === "reply") && !/\b(?:post|tweet|thread|video|pin|comment)\s*(?:id)?\s*[:#=]\s*[A-Za-z0-9:_-]{3,120}/i.test(text)) {
    missingRequired.push("the exact target post/comment ID");
  }
  if (action === "message" && !/\b(?:recipient|user|member)\s*(?:id)?\s*[:#=]\s*[A-Za-z0-9:_-]{3,120}/i.test(text)) {
    missingRequired.push("the exact recipient/user ID");
  }
  if (action === "moderate" && !/\b(?:post|tweet|thread|video|pin|comment)\s*(?:id)?\s*[:#=]\s*[A-Za-z0-9:_-]{3,120}/i.test(text)) {
    missingRequired.push("the exact post or comment ID to moderate");
  }
  if ((action === "update" || action === "delete") && !/\b(?:post|tweet|thread|video|pin|comment|message)\s*(?:id)?\s*[:#=]\s*[A-Za-z0-9:_-]{3,120}/i.test(text)) {
    missingRequired.push("the exact post/comment/message ID to change");
  }
  if (action === "schedule" && !schedule) missingRequired.push("an exact scheduled date/time with timezone");
  missingRequired.push(...schema.required.filter((key) => args[key] === undefined));
  return { args, missingRequired: [...new Set(missingRequired)], schemaAvailable: Object.keys(schema.properties).length > 0 };
}
