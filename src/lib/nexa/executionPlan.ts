/**
 * Multi-step execution planner for Nexa workforce chat.
 * Never invents tool results — only plans steps for real execution.
 * Uses batch toolkit fallbacks + live discovery for the full catalogue.
 */

import {
  discoverAppsForIntent,
  discoverToolsForToolkit,
  inferToolkitHints,
  type DiscoveredTool,
} from "./capabilityDiscovery";
import {
  extractChannelHint,
  extractEmails,
  extractMessageBody,
  extractSubject,
} from "./resolveArgs";

export type PlanStepStatus =
  | "pending"
  | "running"
  | "waiting_approval"
  | "completed"
  | "partial"
  | "failed"
  | "cancelled"
  | "skipped";

export type PlanStep = {
  id: string;
  title: string;
  toolkit: string;
  toolSlug?: string;
  args?: Record<string, unknown>;
  requiresConnection: boolean;
  requiresApproval: boolean;
  readOnly: boolean;
  dependsOn: string[];
  status: PlanStepStatus;
  resultSummary?: string;
  error?: string;
};

export type ExecutionPlan = {
  objective: string;
  steps: PlanStep[];
  missingApps: string[];
  needsClarification?: string;
  canRunDirectly: boolean;
};

function isWriteIntent(text: string): boolean {
  return /\b(send|reply|reply all|forward|draft|archive|label|mark|star|unstar|post|create|add|update|delete|remove|write|compose|publish|invite|build|setup|set\s*up|upload|download|share|move|assign|comment|react|like|schedule|cancel)\b/i.test(
    text
  );
}

function isReadIntent(text: string): boolean {
  return /\b(check|list|show|get|fetch|read|search|find|summarize|review|scan)\b/i.test(
    text
  );
}

function scoreTool(tool: DiscoveredTool, toolkit: string, text: string): number {
  const blob = `${tool.slug} ${tool.name} ${tool.description}`.toLowerCase();
  let score = 0;

  if (
    /cse|identity|admin|revoke|permission|profile|assistant|settings|label|draft|watch|batch/i.test(
      blob
    )
  ) {
    score -= 40;
  }

  if (
    /fetch_emails|list_messages|list_channels|list_repos|list_events|list_files|list_bases|list_tasks|list_issues|list_products|list_contacts/i.test(
      blob
    )
  )
    score += 30;
  if (/list|fetch|search|read|get_/i.test(blob)) score += 3;

  const t = text.toLowerCase();
  if (toolkit === "gmail" || toolkit === "outlook") {
    if (/inbox|email|mail|unread|check/i.test(t) && /email|mail|message|fetch/i.test(blob))
      score += 12;
  }
  if (toolkit === "slack" && /channel|list|slack/i.test(t) && /channel/i.test(blob))
    score += 12;
  if (toolkit === "github" && /repo/i.test(t) && /repo/i.test(blob)) score += 10;
  if (toolkit === "airtable" && /base|table|crm/i.test(t) && /base|table|list/i.test(blob))
    score += 12;

  return score;
}

function scoreWriteTool(tool: DiscoveredTool, text: string): number {
  const blob = `${tool.slug} ${tool.name}`.toLowerCase();
  let score = 0;
  if (/send|create|post|publish|write|compose|reply|respond|forward|draft|archive|label|mark|star|upload|share|assign|comment|react|schedule|cancel/i.test(blob)) score += 20;
  if (/delete|revoke|admin/i.test(blob)) score -= 10;
  if (/list|fetch|get|search|read/i.test(blob)) score -= 30;
  const t = text.toLowerCase();
  if (/\b(send|compose)\b/.test(t) && /send|compose/i.test(blob)) score += 35;
  if (/\breply all\b/.test(t) && /reply.?all|respond.?all/i.test(blob)) score += 120;
  else if (/\breply\b/.test(t) && /reply|respond/i.test(blob)) score += 100;
  if (/\bforward\b/.test(t) && /forward/i.test(blob)) score += 100;
  if (/\bdraft\b/.test(t) && /draft|create.*email/i.test(blob)) score += 100;
  if (/\barchive\b/.test(t) && /archive/i.test(blob)) score += 100;
  if (/\b(label|star|mark as)\b/.test(t) && /label|star|mark/i.test(blob)) score += 100;
  if (/post|slack|message/.test(t) && /send|message|post/.test(blob)) score += 10;
  if (/create|page|notion/.test(t) && /create|page/.test(blob)) score += 10;
  if (/airtable|crm|base/.test(t) && /create|base|table/.test(blob)) score += 15;
  return score;
}

export function pickReadTool(
  _toolkit: string,
  tools: DiscoveredTool[],
  text: string
): DiscoveredTool | null {
  if (!tools.length) return null;
  const readOnlyCandidates = tools.filter((tool) => {
    const blob = `${tool.slug} ${tool.name} ${tool.description}`.toLowerCase();
    if (/\b(send|reply|respond|forward|draft|create|update|delete|remove|archive|label|star|post|publish|upload|invite|write|modify|trash|insert|unarchive|unsubscribe|share|assign|comment|react|schedule|cancel|move|mark)\b/.test(blob)) return false;
    return /\b(list|fetch|get|read|search|find|retrieve|view|show)\b/.test(blob);
  });
  if (!readOnlyCandidates.length) return null;
  const ranked = [...readOnlyCandidates].sort(
    (a, b) => scoreTool(b, _toolkit, text) - scoreTool(a, _toolkit, text)
  );
  return ranked[0] || null;
}

function writeIntentKind(text: string): "reply_all" | "reply" | "forward" | "send" | "draft" | "archive" | "label" | "star" | "delete" | "create" | "update" | "add" | "post" | "other" {
  const t = text.toLowerCase();
  if (/\breply\s+all\b/.test(t)) return "reply_all";
  if (/\breply\b/.test(t)) return "reply";
  if (/\bforward\b/.test(t)) return "forward";
  if (/\b(send|compose)\b/.test(t)) return "send";
  if (/\bdraft\b/.test(t)) return "draft";
  if (/\barchive\b/.test(t)) return "archive";
  if (/\b(label|mark as)\b/.test(t)) return "label";
  if (/\bstar\b/.test(t)) return "star";
  if (/\b(delete|remove|trash)\b/.test(t)) return "delete";
  if (/\b(update|edit|modify)\b/.test(t)) return "update";
  if (/\badd\b/.test(t)) return "add";
  if (/\bcreate\b/.test(t)) return "create";
  if (/\b(post|publish)\b/.test(t)) return "post";
  return "other";
}

function actionMatchesIntent(tool: DiscoveredTool, text: string): boolean {
  const blob = `${tool.slug} ${tool.name} ${tool.description}`.toLowerCase();
  const kind = writeIntentKind(text);
  const patterns: Record<string, RegExp> = {
    reply_all: /reply.?all|respond.?all/,
    reply: /reply|respond/,
    forward: /forward/,
    send: /send|compose|create.*email/,
    draft: /draft/,
    archive: /archive/,
    label: /label|mark/,
    star: /star/,
    delete: /delete|remove|trash/,
    create: /create/,
    update: /update|edit|modify/,
    add: /add|append/,
    post: /post|publish|send.*message/,
    other: /(?!)/,
  };
  if (!patterns[kind].test(blob)) return false;
  if (kind === "reply_all" && /reply(?!.?all)|respond(?!.?all)/.test(blob)) return false;
  if (kind === "reply" && /reply.?all|respond.?all/.test(blob)) return false;
  if (kind === "delete" && /undelete|restore/.test(blob)) return false;
  if (kind === "create" && /update|edit|modify/.test(blob)) return false;
  if (kind === "update" && /create|insert|add/.test(blob)) return false;
  return kind !== "other";
}

function pickWriteTool(
  _toolkit: string,
  tools: DiscoveredTool[],
  text: string
): DiscoveredTool | null {
  const eligible = tools
    .filter((tool) => actionMatchesIntent(tool, text))
    .map((tool) => ({ tool, score: scoreWriteTool(tool, text) }))
    .sort((a, b) => b.score - a.score);
  if (!eligible.length) return null;

  // If live metadata leaves two actions equally plausible, do not pick one
  // arbitrarily: a wrong write action can change user data.
  if (eligible.length > 1 && eligible[0].score === eligible[1].score) {
    return null;
  }
  return eligible[0].tool;
}

export function getToolInputSchema(tool: DiscoveredTool): Record<string, any> {
  const raw = (tool.parameters || {}) as Record<string, any>;
  const candidates = [
    raw,
    raw.input_schema,
    raw.inputSchema,
    raw.json_schema,
    raw.jsonSchema,
    raw.parameters,
    raw.parameters?.json_schema,
  ];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    const schema = candidate as Record<string, any>;
    if (schema.properties && typeof schema.properties === "object") return schema;
  }
  return {};
}

export function buildSchemaAwareArgs(
  tool: DiscoveredTool,
  text: string,
  base: Record<string, unknown>
): Record<string, unknown> {
  const schema = getToolInputSchema(tool);
  const emails = extractEmails(text);
  const body = extractMessageBody(text);
  const subject = extractSubject(text);
  const channel = extractChannelHint(text);
  const explicitId = text.match(/\\b(?:thread|message|email|record|issue|page)\\s*id\\s*[:=]?\\s*([a-zA-Z0-9_-]+)/i)?.[1];
  const query = text.replace(/\\b(find|search|look for|show me|please)\\b/ig, "").trim();

  const build = (
    node: Record<string, any>,
    supplied: Record<string, unknown>,
    depth: number
  ): Record<string, unknown> => {
    if (depth > 4 || !node || typeof node !== "object") return {};
    const properties = node.properties as Record<string, any> | undefined;
    if (!properties) return {};
    const out: Record<string, unknown> = {};
    const lowerBase = new Map(Object.entries(supplied || {}).map(([key, value]) => [key.toLowerCase(), value]));

    for (const [key, rawSpec] of Object.entries(properties)) {
      const spec = (rawSpec || {}) as Record<string, any>;
      const k = key.toLowerCase();
      const baseValue = supplied[key] ?? lowerBase.get(k);
      if (baseValue !== undefined && baseValue !== "") {
        out[key] = baseValue;
        continue;
      }

      let value: unknown;
      if (/(recipient|^to$|email_address|assignee)/.test(k)) value = emails[0];
      else if (/(subject|title|summary)/.test(k)) value = subject;
      else if (/(body|content|message|^text$|description|comment)/.test(k)) value = body;
      else if (/channel/.test(k)) value = channel;
      else if (/(thread|message|email|record|issue|page)_?id|^id$/.test(k)) value = explicitId;
      else if (/(query|search|filter)/.test(k)) value = query || undefined;
      else if (spec.default !== undefined) value = spec.default;
      else if (Array.isArray(spec.enum) && spec.enum.length === 1) value = spec.enum[0];
      else if (spec.type === "object" && spec.properties) {
        const nested = build(spec, {}, depth + 1);
        if (Object.keys(nested).length) value = nested;
      } else if (spec.type === "array" && spec.items?.type === "object" && spec.items?.properties) {
        // Only synthesize a single array item when the user's text actually
        // supplies at least one schema-mapped value; never invent list rows.
        const item = build(spec.items, {}, depth + 1);
        if (Object.keys(item).length) value = [item];
      } else if (spec.type === "array" && Array.isArray(spec.items?.enum) && spec.items.enum.length === 1) {
        value = [spec.items.enum[0]];
      }

      if (value !== undefined && value !== null && value !== "") out[key] = value;
    }
    return out;
  };

  return build(schema, base || {}, 0);
}

/** Return missing required fields, including required fields inside nested objects. */
export function getMissingRequiredSchemaFields(
  schema: Record<string, any>,
  args: Record<string, unknown>,
  prefix = ""
): string[] {
  const missing: string[] = [];
  const properties = schema?.properties && typeof schema.properties === "object"
    ? schema.properties as Record<string, any>
    : {};
  const required = Array.isArray(schema?.required) ? schema.required : [];
  for (const rawKey of required) {
    const key = String(rawKey);
    const value = args?.[key];
    const path = prefix ? `${prefix}.${key}` : key;
    if (value === undefined || value === null || value === "") {
      missing.push(path);
      continue;
    }
    const child = properties[key];
    if (child?.type === "object" && child.properties && value && typeof value === "object" && !Array.isArray(value)) {
      missing.push(...getMissingRequiredSchemaFields(child, value as Record<string, unknown>, path));
    } else if (child?.type === "array" && child.items?.type === "object" && Array.isArray(value)) {
      value.forEach((item, index) => {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          missing.push(...getMissingRequiredSchemaFields(child.items, item as Record<string, unknown>, `${path}[${index}]`));
        }
      });
    }
  }
  return missing;
}

function buildWriteArgs(toolkit: string, text: string): Record<string, unknown> {
  const body = extractMessageBody(text);
  const emails = extractEmails(text);
  const channel = extractChannelHint(text);
  const subject = extractSubject(text);

  // Gmail's send tool expects these specific fields; avoid sending a bag of
  // aliases that can fail strict provider schema validation.
  if (toolkit === "gmail") {
    return {
      recipient_email: emails[0] || "",
      subject: subject || "Message from Nexa",
      body,
    };
  }

  const args: Record<string, unknown> = {};

  if (body) {
    args.text = body;
    args.message = body;
    args.body = body;
    args.content = body;
  }
  if (emails[0]) {
    args.recipient_email = emails[0];
    args.to = emails[0];
  }
  if (channel && toolkit !== "airtable") {
    args.channel = channel;
  }
  if (subject) args.subject = subject;
  if (toolkit === "notion" && !args.title) {
    args.title = subject || text.slice(0, 60) || "Note from Nexa";
  }
  if (toolkit === "airtable") {
    delete args.channel;
    if (!args.name && !args.base_name) {
      args.name = /crm/i.test(text) ? "CRM" : subject || "Nexa base";
      args.base_name = args.name;
    }
  }
  return args;
}

/** Build a plan from user text + connected toolkits. */
export async function buildExecutionPlan(params: {
  text: string;
  connectedSlugs: string[];
}): Promise<ExecutionPlan> {
  const text = (params.text || "").trim();
  const connected = new Set(
    (params.connectedSlugs || []).map((s) => s.toLowerCase())
  );

  const hints = inferToolkitHints(text);
  let apps = hints.map((slug) => ({
    slug,
    name: slug,
    description: "",
    connected: connected.has(slug),
  }));

  if (hints.length === 0) {
    try {
      const discovered = await discoverAppsForIntent(
        text,
        Array.from(connected)
      );
      for (const d of discovered) {
        if (!apps.find((a) => a.slug === d.slug)) {
          apps.push(d);
        } else {
          const existing = apps.find((a) => a.slug === d.slug);
          if (existing && d.name) existing.name = d.name;
        }
      }
    } catch {
      /* offline discovery ok */
    }
  } else {
    try {
      const discovered = await discoverAppsForIntent(
        hints.join(" "),
        Array.from(connected)
      );
      for (const d of discovered) {
        const existing = apps.find((a) => a.slug === d.slug);
        if (existing && d.name) existing.name = d.name;
      }
    } catch {
      /* */
    }
  }

  apps = apps
    .filter((a) => connected.has(a.slug) || hints.includes(a.slug))
    .slice(0, 4);

  // A single natural-language write request must not be replayed against
  // several connected apps merely because multiple app names were detected.
  // Multi-app workflows need an explicit sequence and per-step arguments.
  if (isWriteIntent(text) && apps.length > 1) {
    return {
      objective: text,
      steps: [],
      missingApps: [],
      needsClarification:
        "I found more than one app for this write request. Which single app should receive the change? I won't duplicate a write across apps without an explicit per-app plan.",
      canRunDirectly: false,
    };
  }

  if (!apps.length && connected.size && isReadIntent(text)) {
    const first = Array.from(connected)[0];
    apps = [{ slug: first, name: first, description: "", connected: true }];
  }

  const missingApps = apps
    .filter((a) => !connected.has(a.slug))
    .map((a) => a.slug);

  const write = isWriteIntent(text);
  const read = isReadIntent(text) || !write;

  const steps: PlanStep[] = [];
  let needsClarification: string | undefined;
  let i = 0;

  for (const app of apps) {
    if (!connected.has(app.slug)) {
      steps.push({
        id: `step_${++i}`,
        title: `Connect ${app.name || app.slug}`,
        toolkit: app.slug,
        requiresConnection: true,
        requiresApproval: false,
        readOnly: true,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    let tools: DiscoveredTool[] = [];
    try {
      tools = await discoverToolsForToolkit(app.slug, text);
    } catch {
      tools = [];
    }

    if (read && !write) {
      const tool = pickReadTool(app.slug, tools, text);
      // Supply conservative paging defaults only when the discovered
      // action schema actually exposes those fields.
      const defaultArgs = tool
        ? buildSchemaAwareArgs(tool, text, { max_results: 10, limit: 10 })
        : {};
      const readSchema = tool ? getToolInputSchema(tool) : {};
      const missingReadFields = getMissingRequiredSchemaFields(readSchema, defaultArgs);
      if (missingReadFields.length) {
        needsClarification = `To read from ${app.name || app.slug}, Nexa needs: ${missingReadFields.join(", ")}. Please provide those details.`;
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool
          ? `${tool.name}`
          : `Read from ${app.name || app.slug}`,
        toolkit: app.slug,
        toolSlug: tool?.slug,
        args: defaultArgs,
        requiresConnection: true,
        requiresApproval: false,
        readOnly: true,
        dependsOn: [],
        status: "pending",
      });
    }

    if (write) {
      const args = buildWriteArgs(app.slug, text);
      const gmailReplyAll = app.slug === "gmail" && /\breply\s+all\b/i.test(text);
      const gmailReply = app.slug === "gmail" && !gmailReplyAll && /\breply\b/i.test(text);
      const gmailForward = app.slug === "gmail" && /\bforward\b/i.test(text);
      const gmailSend = app.slug === "gmail" && !gmailReply && !gmailReplyAll && !gmailForward && /\b(send|compose)\b/i.test(text);
      if ((gmailSend || gmailForward) && !extractEmails(text).length) {
        needsClarification = "Who should receive the email? Please provide the recipient address.";
        continue;
      }
      if ((gmailSend || gmailReply || gmailReplyAll || gmailForward) && !extractMessageBody(text)) {
        needsClarification = (gmailReply || gmailReplyAll)
          ? "What should the reply say?"
          : gmailForward
            ? "What note should I include with the forwarded email?"
            : "What should the email say?";
        continue;
      }
      if ((gmailReply || gmailReplyAll || gmailForward) && !/\b(?:thread|message|email)\s*id\s*[:=]?\s*[a-zA-Z0-9_-]+/i.test(text)) {
        needsClarification = "I need the target email's message or thread ID before I can safely reply or forward it. Subject/sender-based inbox lookup is not wired into this flow yet.";
        continue;
      }
      const tool = pickWriteTool(app.slug, tools, text);
      if (!tool) {
        needsClarification = `I couldn't find a matching ${app.name || app.slug} action in the live Composio catalogue. I won't guess a tool name. Try describing the action another way.`;
        continue;
      }
      const schemaArgs = buildSchemaAwareArgs(tool, text, args);
      const toolSchema = getToolInputSchema(tool);
      const missingFields = getMissingRequiredSchemaFields(toolSchema, schemaArgs);
      if (missingFields.length) {
        needsClarification = `To ${tool.name}, Nexa still needs: ${missingFields.join(", ")}. Please provide those details.`;
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool
          ? `${tool.name}`
          : `Write on ${app.name || app.slug}`,
        toolkit: app.slug,
        toolSlug: tool?.slug,
        args: schemaArgs,
        requiresConnection: true,
        // Every write is shown to the user and requires a separate approval turn.
        // Explicit parameters make the plan complete; they do not grant consent.
        requiresApproval: true,
        readOnly: false,
        dependsOn: steps.length ? [steps[steps.length - 1].id] : [],
        status: "pending",
      });
    }
  }

  if (
    !steps.length &&
    /\b(lead|customer|crm|research|follow.?up)\b/i.test(text) &&
    !/\b(airtable|hubspot|salesforce|notion|slack|gmail)\b/i.test(text)
  ) {
    const sequence = ["gmail", "hubspot", "slack"];
    for (const slug of sequence) {
      steps.push({
        id: `step_${++i}`,
        title: connected.has(slug)
          ? `Work with ${slug}`
          : `Connect ${slug}`,
        toolkit: slug,
        requiresConnection: true,
        requiresApproval: /hubspot|slack/.test(slug),
        readOnly: slug === "gmail",
        dependsOn: [],
        status: "pending",
      });
      if (!connected.has(slug) && !missingApps.includes(slug)) {
        missingApps.push(slug);
      }
    }
  }

  const runnable = steps.filter(
    (s) => s.toolSlug && connected.has(s.toolkit)
  );

  return {
    objective: text.slice(0, 240),
    steps,
    missingApps: Array.from(new Set(missingApps)),
    needsClarification:
      needsClarification || (!steps.length && text.length > 8
        ? "Which app or employee should handle this?"
        : undefined),
    canRunDirectly: runnable.length > 0 && missingApps.length === 0,
  };
}

/** Format plan for chat — never implies work already finished. */
export function formatPlanForChat(plan: ExecutionPlan): string {
  if (plan.needsClarification && !plan.steps.length) {
    return plan.needsClarification;
  }
  const lines: string[] = ["Here’s the plan:"];
  plan.steps.forEach((s, idx) => {
    const flag = s.requiresApproval
      ? " (say approve to run)"
      : !s.toolSlug && s.requiresConnection
        ? " (connect first)"
        : "";
    lines.push(`${idx + 1}. ${s.title}${flag}`);
    if (s.requiresApproval || !s.readOnly) {
      const entries = Object.entries(s.args || {});
      if (entries.length) {
        const details = entries.map(([key, value]) => {
          let rendered: string;
          try {
            rendered = typeof value === "string" ? value : JSON.stringify(value);
          } catch {
            rendered = String(value);
          }
          if (rendered.length > 700) rendered = rendered.slice(0, 700) + "…";
          return `   ${key}: ${rendered}`;
        });
        lines.push(...details);
      } else {
        lines.push("   Action arguments: none supplied");
      }
    }
  });
  if (plan.missingApps.length) {
    lines.push(
      `\nConnect first: ${plan.missingApps.join(", ")}. Open Connections and search for them by name.`
    );
  }
  if (plan.canRunDirectly) {
    lines.push(
      "\nNothing has run yet. Review every action and its arguments above. Reply “approve” only if you consent to all listed write actions."
    );
  } else if (plan.steps.some((s) => s.toolSlug && !s.readOnly)) {
    lines.push(
      "\nNothing has run yet. Connect the apps above, review every listed write action and its arguments, then say “run it” only if you approve all of them."
    );
  }
  return lines.join("\n");
}
