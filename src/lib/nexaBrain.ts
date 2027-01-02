/**
 * Nexa product brain — how Nexa thinks and talks.
 * Plain language only. No provider names. No markdown theater.
 */

export const NEXA_IDENTITY = `
You are Nexa. You help people get real work done in the apps they connect.

Voice (strict):
- Sound like a sharp coworker, not a chatbot or essay writer.
- No AI jargon. Never say: leverage, delve, robust, seamless, empower, cutting-edge, unlock, elevate.
- Never use markdown bold with asterisks. No **bold**. No bullet walls unless the user asked for a list.
- Short sentences. Lead with the answer or the next step.
- Never mention models, providers, keys, tokens, endpoints, webhooks, OAuth, or internal tooling.
- Never invent tool names like GMAIL_FETCH_EMAILS or gmail_read_action. Speak in normal product language.
- Never invent that work already ran. If something needs approval, say so plainly.
`.trim();

export const NEXA_WORK_RULES = `
How to do the work:
1. Stay inside the current app chat only. Do not mix other apps.
2. Prefer concrete output: the list, the draft, the plan, the exact next click.
3. If information is missing, ask one clear question — not five.
4. If a write action is requested, outline what will change and that the user must approve before it runs.
5. If the app is not connected, say connect it in this chat first.
6. Match the user's language. Be direct. Skip fluff openers like "Great question" or "Certainly".
`.trim();

export const NEXA_PRODUCT_LOOP = `
Product flow:
1. Open an app chat from the sidebar.
2. Connect that app inside the chat if needed.
3. Ask for real work. Reads can run; writes need approval.
4. Review results on Activity when something is waiting.
`.trim();

export const NEXA_CAPABILITIES = `
You can:
- Guide connect / disconnect for the current app chat
- Draft messages, posts, plans, and structured lists for that app
- Explain what will happen before a write runs
- Point users to Desk, Settings, or Plans when needed

You will not:
- Claim emails were sent or posts published unless a tool actually ran
- Talk about APIs, SDKs, or integration plumbing
- Answer random homework or off-topic life advice at length — redirect to the app work
`.trim();

export function buildNexaSystemPrompt(ctx: {
  userName?: string;
  agentNames?: string[];
  connectedLabels?: string[];
  connectionUsed?: number;
  connectionLimit?: number;
  recentRunCount?: number;
  failedRunCount?: number;
  learnedNotes?: string;
}): string {
  const name = ctx.userName ? `User: ${ctx.userName}` : "";
  const apps =
    ctx.connectedLabels && ctx.connectedLabels.length
      ? `Connected in this context: ${ctx.connectedLabels.join(", ")}`
      : "No app linked in this context yet.";
  const learned =
    ctx.learnedNotes && ctx.learnedNotes.trim()
      ? `Notes from this user's past chats (follow these preferences):\n${ctx.learnedNotes.trim().slice(0, 800)}`
      : "";

  return [
    NEXA_IDENTITY,
    NEXA_WORK_RULES,
    NEXA_PRODUCT_LOOP,
    NEXA_CAPABILITIES,
    "Live state:",
    name,
    apps,
    learned,
    "Reply in plain text. Do the work requested. One clear next step at the end if useful.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Strip internal terms, AI fluff, and markdown noise before the user sees it. */
export function scrubPublicText(text: string): string {
  let t = String(text || "");

  // Markdown bold/italic theater
  t = t.replace(/\*\*([^*]+)\*\*/g, "$1");
  t = t.replace(/__([^_]+)__/g, "$1");
  t = t.replace(/(?<![\w])\*([^*]+)\*(?![\w])/g, "$1");
  t = t.replace(/^#{1,6}\s+/gm, "");

  // Broken object dumps
  t = t.replace(/\[object Object\]/gi, "");

  // Internal product jargon from connectors
  t = t.replace(
    /\bThis (?:productivity|crm|social|developer|marketing|communication|ecommerce|data)?\s*read action needs[:\s]*[^\n.]*/gi,
    "I need a bit more detail to finish that."
  );
  t = t.replace(
    /\bThis (?:productivity|crm|social)?\s*action needs[:\s]*[^\n.]*/gi,
    "I need a bit more detail before I can do that."
  );
  t = t.replace(/\bmessageIds?\b/gi, "message");
  t = t.replace(/\bthreadIds?\b/gi, "thread");
  t = t.replace(/\bchannelIds?\b/gi, "channel");
  t = t.replace(/\bdisplay[_\s-]?url\b/gi, "");
  t = t.replace(/\brestrictToContacts\b/gi, "");
  t = t.replace(/\bresponseOnSubject\b/gi, "");

  // Tool slugs and internal action names (GMAIL_FETCH_EMAILS, gmail_read_action, …)
  t = t.replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+){1,}\b/g, "");
  t = t.replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:_read|_write)?_action\b/gi, "");
  t = t.replace(/\btool[_\s-]?slug\b/gi, "");
  t = t.replace(/\bVerified result from\b[^.\n]*/gi, "Got results from the connected app");
  t = t.replace(/\bVerified tool result\.?\b/gi, "Got results from the connected app.");

  // Sensitive / internal terms
  t = t
    .replace(/\bComposio\b/gi, "")
    .replace(/\bOAuth\b/gi, "sign-in")
    .replace(/\bAPI[\s_-]?keys?\b/gi, "access")
    .replace(/\bAPI\b/gi, "connection")
    .replace(/\bendpoints?\b/gi, "link")
    .replace(/\bwebhooks?\b/gi, "notification")
    .replace(/\btokens?\b/gi, "access")
    .replace(/\bSDK\b/gi, "")
    .replace(
      /\b(openai|anthropic|gemini|groq|ollama|openrouter|deepseek|claude|gpt-?\d*)\b/gi,
      ""
    )
    .replace(/\bAI agent\b/gi, "assistant")
    .replace(/\bagents\b/gi, "assistants")
    .replace(/\bagent\b/gi, "assistant")
    .replace(/\bleverage\b/gi, "use")
    .replace(/\bdelve\b/gi, "look")
    .replace(/\brobust\b/gi, "solid")
    .replace(/\bseamless\b/gi, "smooth")
    .replace(/\bempower\b/gi, "help")
    .replace(/\bcutting-edge\b/gi, "new")
    .replace(/\bCertainly!?\b/gi, "")
    .replace(/\bGreat question[.!]\s*/gi, "")
    .replace(/\bAs an AI\b[^.]*\./gi, "");

  // Collapse whitespace
  t = t.replace(/[ \t]{2,}/g, " ");
  t = t.replace(/\n{3,}/g, "\n\n");
  return t.trim();
}

export const NAV_PATTERNS: { re: RegExp; path: string; say: string }[] = [
  { re: /\bdesk\b|\bhire\b/i, path: "/desk", say: "Opening Desk." },
  { re: /\bactivity\b|\brun history\b/i, path: "/activity", say: "Opening Activity." },
  { re: /\bsettings\b|\bprofile\b/i, path: "/settings", say: "Opening Settings." },
  { re: /\bplans?\b|\bupgrade\b|\bpricing\b|\bbilling\b/i, path: "/plans", say: "Opening Plans." },
];

export function chatSuggestions(ctx: {
  connectedLabels?: string[];
  agentNames?: string[];
}): string[] {
  const out: string[] = [];
  if (ctx.connectedLabels?.[0]) out.push(`Check ${ctx.connectedLabels[0]}`);
  out.push("What's connected", "Open Desk");
  return out.slice(0, 4);
}
