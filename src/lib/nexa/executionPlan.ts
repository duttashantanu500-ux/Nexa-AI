/**
 * Build an execution plan for a natural-language work request.
 * Prefers connected apps + safe read tools; never invents success.
 * Works for the full launch 100 catalogue via discovery + toolkitFallbacks.
 */

import {
  discoverToolsForToolkit,
  discoverAppsForIntent,
  type DiscoveredTool,
} from "@/lib/nexa/capabilityDiscovery";
import {
  getReadFallback,
  getWriteFallback,
  guessGenericReadSlug,
} from "@/lib/nexa/toolkitFallbacks";
import {
  buildCrmReadArgs,
  buildCrmToolArgs,
  getCrmAction,
  getCrmEntity,
  isCrmConnector,
  scoreCrmTool,
} from "@/lib/nexa/crmConnectors";
import {
  buildAiToolArgs,
  getAiAction,
  isAiConnector,
  scoreAiTool,
} from "@/lib/nexa/aiConnectors";
import {
  buildSocialToolArgs,
  getSocialAction,
  isSocialConnector,
  scoreSocialTool,
} from "@/lib/nexa/socialConnectors";
import {
  buildDeveloperToolArgs,
  getDeveloperAction,
  isDeveloperConnector,
  scoreDeveloperTool,
} from "@/lib/nexa/developerConnectors";
import {
  buildProductivityToolArgs,
  getProductivityAction,
  isProductivityConnector,
  scoreProductivityTool,
} from "@/lib/nexa/productivityConnectors";
import {
  buildCommunicationToolArgs,
  getCommunicationAction,
  isCommunicationConnector,
  scoreCommunicationTool,
} from "@/lib/nexa/communicationConnectors";
import {
  buildMarketingToolArgs,
  getMarketingAction,
  isHubSpotMarketingIntent,
  isMarketingConnector,
  scoreMarketingTool,
} from "@/lib/nexa/marketingConnectors";
import {
  buildCustomerSupportToolArgs,
  getCustomerSupportAction,
  isCustomerSupportConnector,
  scoreCustomerSupportTool,
} from "@/lib/nexa/customerSupportConnectors";
import {
  buildEcommerceToolArgs,
  getEcommerceAction,
  isEcommerceConnector,
  scoreEcommerceTool,
} from "@/lib/nexa/ecommerceConnectors";
import {
  buildDataFormsToolArgs,
  getDataFormsAction,
  isDataFormsConnector,
  scoreDataFormsTool,
} from "@/lib/nexa/dataFormsConnectors";

export type PlanStepStatus = "pending" | "running" | "done" | "failed";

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
};

export type ExecutionPlan = {
  objective: string;
  steps: PlanStep[];
  missingApps: string[];
  canRunDirectly: boolean;
  needsClarification?: string;
};

function isReadIntent(text: string): boolean {
  return /\b(check|list|show|get|fetch|read|search|find|summarize|review|scan)\b/i.test(
    text
  );
}

function isWriteIntent(text: string): boolean {
  const crmAction = getCrmAction(text);
  if (crmAction !== "unknown" && crmAction !== "read") return true;
  const aiAction = getAiAction(text);
  if (aiAction !== "unknown" && aiAction !== "read") return true;
  const developerAction = getDeveloperAction(text);
  if (developerAction !== "unknown" && developerAction !== "read") return true;
  const productivityAction = getProductivityAction(text);
  if (productivityAction !== "unknown" && productivityAction !== "read") return true;
  const communicationAction = getCommunicationAction(text);
  if (communicationAction !== "unknown" && communicationAction !== "read") return true;
  const marketingAction = getMarketingAction(text);
  if (marketingAction !== "unknown" && marketingAction !== "read") return true;
  const supportAction = getCustomerSupportAction(text);
  if (supportAction !== "unknown" && supportAction !== "read") return true;
  const ecommerceAction = getEcommerceAction(text);
  if (ecommerceAction !== "unknown" && ecommerceAction !== "read") return true;
  const dataFormsAction = getDataFormsAction(text);
  if (dataFormsAction !== "unknown" && dataFormsAction !== "read") return true;
  return /\b(send|dm|direct message|post|create|write|publish|update|delete|compose|reply|schedule|comment|upload|share|invite|remove|archive|assign|merge|qualify|convert|log|record|moderate|deploy|rollback|run|trigger|push)\b/i.test(text);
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

  // Prefer inbox list tools over single-message fetch when no message id given
  if (
    /by_message_id|message_by_id|get_message_by|fetch_message_by/i.test(blob) &&
    !/\b(message[_ ]?id|mid)[=:\s]/i.test(text)
  ) {
    score -= 50;
  }
  if (/fetch_emails/i.test(blob)) score += 15;

  const t = text.toLowerCase();
  if (toolkit === "gmail" || toolkit === "outlook") {
    if (/inbox|email|mail|unread|check|latest/i.test(t) && /email|mail|message|fetch/i.test(blob))
      score += 12;
  }
  if (toolkit === "slack" && /channel|list|slack/i.test(t) && /channel/i.test(blob))
    score += 12;
  if (toolkit === "airtable" && /base|table|crm/i.test(t) && /base|table|list/i.test(blob))
    score += 12;

  return score;
}

function scoreWriteTool(tool: DiscoveredTool, text: string): number {
  const blob = `${tool.slug} ${tool.name}`.toLowerCase();
  let score = 0;
  if (/send|create|post|publish|write|compose/i.test(blob)) score += 20;
  if (/delete|revoke|admin/i.test(blob)) score -= 10;
  if (/list|fetch|get|search|read/i.test(blob)) score -= 30;
  const t = text.toLowerCase();
  if (/send|email|mail/.test(t) && /send|email|mail/.test(blob)) score += 10;
  if (/post|slack|message/.test(t) && /send|message|post/.test(blob)) score += 10;
  if (/create|page|notion/.test(t) && /create|page/.test(blob)) score += 10;
  if (
    /airtable|crm|base|record|row/.test(t) &&
    /create.*record|record.*create|create.*row|row.*create/.test(blob)
  )
    score += 35;
  if (/airtable|crm|base|table/.test(t) && /create.*base|create.*table/.test(blob)) score += 5;
  return score;
}

function pickReadTool(
  toolkit: string,
  tools: DiscoveredTool[],
  text: string
): DiscoveredTool | null {
  const tk = toolkit.toLowerCase();
  const fb = getReadFallback(tk);
  const fallback: DiscoveredTool | null = fb
    ? { slug: fb.slug, name: fb.name, description: fb.name, toolkit: fb.toolkit }
    : null;

  if (tools.length) {
    const ranked = [...tools].sort(
      (a, b) => scoreTool(b, tk, text) - scoreTool(a, tk, text)
    );
    const best = ranked[0];
    const score = best ? scoreTool(best, tk, text) : -999;
    if (best && score >= 15) return best;
    if (best && score >= 0) return best;
  }

  if (fallback) return fallback;

  return {
    slug: guessGenericReadSlug(tk),
    name: `List ${tk}`,
    description: "Generic list",
    toolkit: tk,
  };
}

function pickWriteTool(
  toolkit: string,
  tools: DiscoveredTool[],
  text: string
): DiscoveredTool | null {
  const tk = toolkit.toLowerCase();
  const fb = getWriteFallback(tk);
  const fallback: DiscoveredTool | null = fb
    ? { slug: fb.slug, name: fb.name, description: fb.name, toolkit: fb.toolkit }
    : null;
  if (tools.length) {
    const ranked = [...tools].sort(
      (a, b) => scoreWriteTool(b, text) - scoreWriteTool(a, text)
    );
    const best = ranked[0];
    if (best && scoreWriteTool(best, text) >= 10) return best;
  }
  return fallback;
}

function extractEmails(text: string): string[] {
  return Array.from(
    new Set(
      (text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map((e) =>
        e.toLowerCase()
      )
    )
  );
}

function extractChannelHint(text: string): string | null {
  const m = text.match(/#([a-z0-9_-]{2,80})/i);
  return m ? m[1] : null;
}

function extractMessageBody(text: string): string | null {
  const m = text.match(
    /(?:say|message|text|body)\s*[:=]\s*["']?([\s\S]{3,400})["']?$/i
  );
  return m ? m[1].trim() : null;
}

function buildWriteArgs(toolkit: string, text: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const emails = extractEmails(text);
  const channel = extractChannelHint(text);
  const body = extractMessageBody(text);
  if (emails[0]) {
    args.recipient_email = emails[0];
    args.to = emails[0];
  }
  if (channel) {
    args.channel = channel.startsWith("#") ? channel : `#${channel}`;
    args.channel_id = channel;
  }
  if (body) {
    args.text = body;
    args.message = body;
    args.content = body;
    args.body = body;
  }
  if (/subject\s*[:=]\s*([^\n]+)/i.test(text)) {
    args.subject = text.match(/subject\s*[:=]\s*([^\n]+)/i)?.[1]?.trim();
  }
  return args;
}

/** Infer toolkit slugs from free text — covers launch 100 by name match. */
function inferToolkitHints(text: string): string[] {
  const lower = text.toLowerCase();
  const hints: string[] = [];
  const hintMap: [RegExp, string][] = [
    [/\bgmail\b|\binbox\b|\bemail\b|\bmail\b/, "gmail"],
    [/\bslack\b/, "slack"],
    [/\bnotion\b/, "notion"],
    [/\bgithub\b/, "github"],
    [/\bdrive\b|\bgoogle drive\b/, "googledrive"],
    [/\bcalendar\b|\bgoogle calendar\b/, "googlecalendar"],
    [/\bsheets?\b/, "googlesheets"],
    [/\bdocs?\b/, "googledocs"],
    [/\bhubspot\b/, "hubspot"],
    [/\bsalesforce\b/, "salesforce"],
    [/\bpipedrive\b/, "pipedrive"],
    [/\bairtable\b/, "airtable"],
    [/\basana\b/, "asana"],
    [/\btrello\b/, "trello"],
    [/\bjira\b/, "jira"],
    [/\blinear\b/, "linear"],
    [/\bdiscord\b/, "discord"],
    [/\boutlook\b/, "outlook"],
    [/\bzoom\b/, "zoom"],
    [/\blinkedin\b/, "linkedin"],
    [/\btwitter\b|\bx\.com\b/, "twitter"],
    [/\byoutube\b/, "youtube"],
    [/\binstagram\b/, "instagram"],
    [/\bfacebook\b/, "facebook"],
    [/\btelegram\b/, "telegram"],
    [/\bwhatsapp\b/, "whatsapp"],
    [/\bshopify\b/, "shopify"],
    [/\bzendesk\b/, "zendesk"],
    [/\bintercom\b/, "intercom"],
    [/\bmonday\b/, "monday"],
    [/\bclickup\b/, "clickup"],
    [/\bstripe\b/, "stripe"],
    [/\bdropbox\b/, "dropbox"],
    [/\bfigma\b/, "figma"],
    [/\bvercel\b/, "vercel"],
    [/\bsupabase\b/, "supabase"],
    [/\bcalendly\b/, "calendly"],
    [/\bmailchimp\b/, "mailchimp"],
    [/\bsendgrid\b/, "sendgrid"],
    [/\bteams\b|\bmicrosoft teams\b/, "microsoftteams"],
  ];
  for (const [re, slug] of hintMap) {
    if (re.test(lower) && !hints.includes(slug)) hints.push(slug);
  }
  return hints;
}

export async function buildExecutionPlan(params: {
  text: string;
  connectedSlugs: string[];
  preferredToolkit?: string;
  mediaAttachment?: { name: string; mimetype: "image/jpeg"; s3key: string };
  draftedCaption?: string;
  draftedAltText?: string;
}): Promise<ExecutionPlan> {
  const text = String(params.text || "").trim();
  const connected = new Set(
    (params.connectedSlugs || []).map((s) => String(s).toLowerCase().trim()).filter(Boolean)
  );

  // Name-match any connected toolkit (covers all 100 without hand maps)
  const hints = inferToolkitHints(text);
  const preferredToolkit = String(params.preferredToolkit || "").toLowerCase().trim();
  if (preferredToolkit && connected.has(preferredToolkit) && !hints.includes(preferredToolkit)) {
    hints.unshift(preferredToolkit);
  }
  for (const slug of connected) {
    const pat = slug.replace(/_/g, "[_\\s]?");
    if (new RegExp(`\\b${pat}\\b`, "i").test(text) && !hints.includes(slug)) {
      hints.push(slug);
    }
  }

  let apps = hints.map((slug) => ({
    slug,
    name: slug,
    description: "",
    connected: connected.has(slug),
  }));

  if (hints.length === 0) {
    try {
      const discovered = await discoverAppsForIntent(text, Array.from(connected));
      for (const d of discovered) {
        if (!apps.find((a) => a.slug === d.slug)) apps.push(d);
      }
    } catch {
      /* offline discovery ok */
    }
  }

  apps = (hints.length
    ? apps.filter((a) => connected.has(a.slug) || hints.includes(a.slug))
    : apps
  ).slice(0, 4);

  if (!apps.length && connected.size && isReadIntent(text)) {
    const first = Array.from(connected)[0];
    apps = [{ slug: first, name: first, description: "", connected: true }];
  }

  const missingApps = apps.filter((a) => !connected.has(a.slug)).map((a) => a.slug);
  const write = isWriteIntent(text);
  const read = isReadIntent(text) || !write;

  const steps: PlanStep[] = [];
  let i = 0;
  let needsClarification: string | undefined;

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
      const lower = text.toLowerCase();
      const instagramToolMatch = (patterns: RegExp[]) =>
        tools.find((tool) => patterns.some((pattern) => pattern.test(tool.slug)));
      const marketingAction = isMarketingConnector(app.slug) ? getMarketingAction(text) : "unknown";
      if (isMarketingConnector(app.slug) && marketingAction === "read") {
        const rankedMarketing = [...tools].sort((a, b) =>
          scoreMarketingTool(app.slug, text, b) - scoreMarketingTool(app.slug, text, a)
        );
        const marketingTool = rankedMarketing[0];
        if (!marketingTool || scoreMarketingTool(app.slug, text, marketingTool) < 55) {
          needsClarification = "This marketing connection did not expose a matching safe read action.";
          continue;
        }
        const preparedMarketing = buildMarketingToolArgs(text, marketingTool, app.slug);
        if (!preparedMarketing.schemaAvailable || preparedMarketing.missingRequired.length) {
          needsClarification = "This marketing read action needs: " + preparedMarketing.missingRequired.join(", ") + ".";
          continue;
        }
        steps.push({
          id: `step_${++i}`,
          title: marketingTool.name,
          toolkit: app.slug,
          toolSlug: marketingTool.slug,
          args: preparedMarketing.args,
          requiresConnection: true,
          requiresApproval: false,
          readOnly: true,
          dependsOn: [],
          status: "pending",
        });
        continue;
      }
      const dataFormsAction = isDataFormsConnector(app.slug) ? getDataFormsAction(text, app.slug) : "unknown";
      if (isDataFormsConnector(app.slug) && dataFormsAction === "read") {
        const rankedData = [...tools].sort((a, b) =>
          scoreDataFormsTool(app.slug, text, b) - scoreDataFormsTool(app.slug, text, a)
        );
        const dataTool = rankedData[0];
        if (!dataTool || scoreDataFormsTool(app.slug, text, dataTool) < 55) {
          needsClarification = "This data connection did not expose a matching safe read action.";
          continue;
        }
        const preparedData = buildDataFormsToolArgs(text, dataTool, app.slug);
        if (!preparedData.schemaAvailable || preparedData.missingRequired.length) {
          needsClarification = "This data read action needs: " + preparedData.missingRequired.join(", ") + ".";
          continue;
        }
        steps.push({
          id: `step_${++i}`,
          title: dataTool.name,
          toolkit: app.slug,
          toolSlug: dataTool.slug,
          args: preparedData.args,
          requiresConnection: true,
          requiresApproval: false,
          readOnly: true,
          dependsOn: [],
          status: "pending",
        });
        continue;
      }
      const ecommerceAction = isEcommerceConnector(app.slug) ? getEcommerceAction(text) : "unknown";
      if (isEcommerceConnector(app.slug) && ecommerceAction === "read") {
        const rankedEcommerce = [...tools].sort((a, b) =>
          scoreEcommerceTool(app.slug, text, b) - scoreEcommerceTool(app.slug, text, a)
        );
        const ecommerceTool = rankedEcommerce[0];
        if (!ecommerceTool || scoreEcommerceTool(app.slug, text, ecommerceTool) < 55) {
          needsClarification = "This store connection did not expose a matching safe read action.";
          continue;
        }
        const preparedEcommerce = buildEcommerceToolArgs(text, ecommerceTool, app.slug);
        if (!preparedEcommerce.schemaAvailable || preparedEcommerce.missingRequired.length) {
          needsClarification = "This store read action needs: " + preparedEcommerce.missingRequired.join(", ") + ".";
          continue;
        }
        steps.push({
          id: `step_${++i}`,
          title: ecommerceTool.name,
          toolkit: app.slug,
          toolSlug: ecommerceTool.slug,
          args: preparedEcommerce.args,
          requiresConnection: true,
          requiresApproval: false,
          readOnly: true,
          dependsOn: [],
          status: "pending",
        });
        continue;
      }
      const customerSupportAction = isCustomerSupportConnector(app.slug) ? getCustomerSupportAction(text) : "unknown";
      if (isCustomerSupportConnector(app.slug) && customerSupportAction === "read") {
        const rankedSupport = [...tools].sort((a, b) =>
          scoreCustomerSupportTool(app.slug, text, b) - scoreCustomerSupportTool(app.slug, text, a)
        );
        const supportTool = rankedSupport[0];
        if (!supportTool || scoreCustomerSupportTool(app.slug, text, supportTool) < 55) {
          needsClarification = "This support connection did not expose a matching safe read action.";
          continue;
        }
        const preparedSupport = buildCustomerSupportToolArgs(text, supportTool);
        if (!preparedSupport.schemaAvailable || preparedSupport.missingRequired.length) {
          needsClarification = "This support read action needs: " + preparedSupport.missingRequired.join(", ") + ".";
          continue;
        }
        steps.push({
          id: `step_${++i}`,
          title: supportTool.name,
          toolkit: app.slug,
          toolSlug: supportTool.slug,
          args: preparedSupport.args,
          requiresConnection: true,
          requiresApproval: false,
          readOnly: true,
          dependsOn: [],
          status: "pending",
        });
        continue;
      }
      const communicationAction = isCommunicationConnector(app.slug) ? getCommunicationAction(text) : "unknown";
      if (isCommunicationConnector(app.slug) && communicationAction === "read") {
        const rankedCommunication = [...tools].sort((a, b) =>
          scoreCommunicationTool(app.slug, text, b) - scoreCommunicationTool(app.slug, text, a)
        );
        const communicationTool = rankedCommunication[0];
        if (!communicationTool || scoreCommunicationTool(app.slug, text, communicationTool) < 55) {
          needsClarification = "This communication connection did not expose a matching safe read action. I won't select a send, call or invite tool for a read request.";
          continue;
        }
        const preparedCommunication = buildCommunicationToolArgs(text, communicationTool, app.slug);
        if (!preparedCommunication.schemaAvailable || preparedCommunication.missingRequired.length) {
          needsClarification = "This communication read action needs: " + preparedCommunication.missingRequired.join(", ") + ".";
          continue;
        }
        steps.push({
          id: `step_${++i}`,
          title: communicationTool.name,
          toolkit: app.slug,
          toolSlug: communicationTool.slug,
          args: preparedCommunication.args,
          requiresConnection: true,
          requiresApproval: false,
          readOnly: true,
          dependsOn: [],
          status: "pending",
        });
        continue;
      }
      const productivityAction = isProductivityConnector(app.slug) ? getProductivityAction(text) : "unknown";
      if (isProductivityConnector(app.slug) && productivityAction === "read") {
        const rankedProductivity = [...tools].sort((a, b) =>
          scoreProductivityTool(app.slug, text, b) - scoreProductivityTool(app.slug, text, a)
        );
        const productivityTool = rankedProductivity[0];
        if (!productivityTool || scoreProductivityTool(app.slug, text, productivityTool) < 55) {
          needsClarification = "This productivity connection did not expose a matching safe read action. I won't select a send, share or update tool for a read request.";
          continue;
        }
        const preparedProductivity = buildProductivityToolArgs(text, productivityTool, app.slug);
        if (!preparedProductivity.schemaAvailable || preparedProductivity.missingRequired.length) {
          needsClarification = "This productivity read action needs: " + preparedProductivity.missingRequired.join(", ") + ".";
          continue;
        }
        steps.push({
          id: `step_${++i}`,
          title: productivityTool.name,
          toolkit: app.slug,
          toolSlug: productivityTool.slug,
          args: preparedProductivity.args,
          requiresConnection: true,
          requiresApproval: false,
          readOnly: true,
          dependsOn: [],
          status: "pending",
        });
        continue;
      }
      const developerAction = isDeveloperConnector(app.slug) ? getDeveloperAction(text) : "unknown";
      if (isDeveloperConnector(app.slug) && developerAction === "read") {
        if (/\b(env[_ -]?(?:vars?|variables?)|environment[_ -]?variables?|secrets?|tokens?|api[_ -]?keys?|credentials?|private[_ -]?keys?)\b/i.test(text)) {
          needsClarification = "Secret and environment-variable values are never read or displayed in this workflow. Use the provider's secure settings instead.";
          continue;
        }
        const rankedDeveloper = [...tools].sort((a, b) =>
          scoreDeveloperTool(app.slug, text, b) - scoreDeveloperTool(app.slug, text, a)
        );
        const developerTool = rankedDeveloper[0];
        if (!developerTool || scoreDeveloperTool(app.slug, text, developerTool) < 55) {
          needsClarification = "This developer connection did not expose a matching safe read action. I won't select a write, merge or deployment tool for a read request.";
          continue;
        }
        const preparedDeveloper = buildDeveloperToolArgs(text, developerTool);
        if (!preparedDeveloper.schemaAvailable || preparedDeveloper.missingRequired.length) {
          needsClarification = "This developer read action needs: " + preparedDeveloper.missingRequired.join(", ") + ".";
          continue;
        }
        steps.push({
          id: `step_${++i}`,
          title: developerTool.name,
          toolkit: app.slug,
          toolSlug: developerTool.slug,
          args: preparedDeveloper.args,
          requiresConnection: true,
          requiresApproval: false,
          readOnly: true,
          dependsOn: [],
          status: "pending",
        });
        continue;
      }
      const socialAction = isSocialConnector(app.slug) && app.slug !== "instagram" ? getSocialAction(text) : "unknown";
      if (isSocialConnector(app.slug) && app.slug !== "instagram" && socialAction === "read") {
        const rankedSocial = [...tools].sort((a, b) =>
          scoreSocialTool(app.slug, text, b) - scoreSocialTool(app.slug, text, a)
        );
        const socialTool = rankedSocial[0];
        if (!socialTool || scoreSocialTool(app.slug, text, socialTool) < 55) {
          needsClarification = "This social connection did not expose a matching safe read action. I won't select a publishing or moderation tool for a read request.";
          continue;
        }
        const preparedSocial = buildSocialToolArgs(text, socialTool, app.slug);
        if (!preparedSocial.schemaAvailable || preparedSocial.missingRequired.length) {
          needsClarification = "This social read action needs: " + preparedSocial.missingRequired.join(", ") + ".";
          continue;
        }
        steps.push({
          id: `step_${++i}`,
          title: socialTool.name,
          toolkit: app.slug,
          toolSlug: socialTool.slug,
          args: preparedSocial.args,
          requiresConnection: true,
          requiresApproval: false,
          readOnly: true,
          dependsOn: [],
          status: "pending",
        });
        continue;
      }
      const crmAction = isCrmConnector(app.slug) ? getCrmAction(text) : "unknown";
      const aiAction = isAiConnector(app.slug) ? getAiAction(text) : "unknown";
      if (isAiConnector(app.slug) && aiAction === "read") {
        const rankedAi = [...tools].sort((a, b) =>
          scoreAiTool(app.slug, text, b) - scoreAiTool(app.slug, text, a)
        );
        const aiTool = rankedAi[0];
        if (!aiTool || scoreAiTool(app.slug, text, aiTool) < 50) {
          needsClarification = "This provider did not expose a safe read action for that request. I won't select a generation or account-management action.";
          continue;
        }
        const preparedAi = buildAiToolArgs(text, aiTool);
        if (!preparedAi.schemaAvailable || preparedAi.missingRequired.length) {
          needsClarification = "The provider read action needs verified input fields: " + preparedAi.missingRequired.join(", ") + ".";
          continue;
        }
        steps.push({
          id: `step_${++i}`,
          title: aiTool.name,
          toolkit: app.slug,
          toolSlug: aiTool.slug,
          args: preparedAi.args,
          requiresConnection: true,
          requiresApproval: false,
          readOnly: true,
          dependsOn: [],
          status: "pending",
        });
        continue;
      }
      if (isCrmConnector(app.slug) && crmAction === "import") {
        needsClarification = "I can review a CSV/JSON file and prepare a field mapping, but this CRM connection has not exposed a verified bulk-import action. I won't create or change multiple records without a matching provider action and an approved record preview.";
        continue;
      }
      const crmReadTool = isCrmConnector(app.slug)
        ? [...tools].sort((a, b) => scoreCrmTool(app.slug, text, b) - scoreCrmTool(app.slug, text, a))[0]
        : undefined;
      const crmReadScore = crmReadTool ? scoreCrmTool(app.slug, text, crmReadTool) : -100;
      const selectedCrmReadTool = crmReadScore >= 40 ? crmReadTool : undefined;
      if (isCrmConnector(app.slug) && !selectedCrmReadTool) {
        needsClarification = "Specify the CRM record type you want to read (for example, contacts, leads, companies/accounts, deals/opportunities, tasks, or activities). I won't choose an unrelated record list.";
        continue;
      }
      const instagramTool = app.slug === "instagram"
        ? (
            /insight|analytics|reach|engagement/.test(lower)
              ? instagramToolMatch([/GET_IG_MEDIA_INSIGHTS/i, /GET_USER_INSIGHTS/i])
              : /profile|account info|username|followers/.test(lower)
                ? instagramToolMatch([/GET_USER_INFO/i])
                : /comments/.test(lower)
                  ? instagramToolMatch([/GET_IG_MEDIA_COMMENTS/i])
                  : /conversation/.test(lower)
                    ? instagramToolMatch([/LIST_ALL_CONVERSATIONS/i])
                    : /messages/.test(lower)
                      ? instagramToolMatch([/LIST_ALL_MESSAGES/i])
                      : instagramToolMatch([/GET_IG_USER_MEDIA/i, /GET_USER_MEDIA/i])
          )
        : undefined;
      const tool = instagramTool || selectedCrmReadTool || pickReadTool(app.slug, tools, text);
      const crmReadPrepared = selectedCrmReadTool ? buildCrmReadArgs(text, selectedCrmReadTool) : undefined;
      if (crmReadPrepared?.missingRequired.length) {
        needsClarification = "This CRM read action needs: " + crmReadPrepared.missingRequired.join(", ") + ". Please provide those details before I read the records.";
        continue;
      }
      const crmReadArgs = crmReadPrepared?.args;
      const defaultArgs = crmReadArgs || (
        tool?.slug === "GMAIL_FETCH_EMAILS"
          ? { max_results: 10 }
          : tool?.slug === "NOTION_SEARCH"
            ? { query: "" }
            : tool?.slug === "SLACK_LIST_CHANNELS"
              ? {}
              : app.slug === "instagram" && /GET_IG_USER_MEDIA|GET_USER_MEDIA/i.test(tool?.slug || "")
                ? {
                    ig_user_id: "me",
                    fields: "id,media_type,media_url,permalink,caption,timestamp,like_count,comments_count",
                    limit: 10,
                  }
                : app.slug === "instagram" && /LIST_ALL_CONVERSATIONS/i.test(tool?.slug || "")
                  ? { user_id: "me", limit: 25, fields: "id,participants,updated_time" }
                  : app.slug === "instagram" && /GET_USER_INFO|GET_USER_INSIGHTS|GET_IG_MEDIA_INSIGHTS/i.test(tool?.slug || "")
                    ? { ig_user_id: "me" }
                    : {}
      )
      steps.push({
        id: `step_${++i}`,
        title: tool ? `${tool.name}` : `Read from ${app.name || app.slug}`,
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

    if (
      write &&
      app.slug === "instagram" &&
      /\b(comment|reply)\b/i.test(text) &&
      !/\b(dm|direct message|conversation|inbox)\b/i.test(text)
    ) {
      const commentId = text.match(/([0-9]{8,30})/)?.[1] || "";
      const bodyMatch =
        text.match(/\b(?:saying|with|message|text)\s*[:：]?\s*["']?([\s\S]+?)["']?$/i) ||
        text.match(/:\s*["'](.+?)["']\s*$/) ||
        text.match(/:\s*([\s\S]+)$/);
      const commentBody = (bodyMatch?.[1] || "").trim();
      const commentHashtags = commentBody.match(/#[\p{L}\p{N}_]+/gu) || [];
      const commentUrls = commentBody.match(/https?:\/\/\S+/gi) || [];
      const isAllCaps = /[A-Za-z]/.test(commentBody) && commentBody === commentBody.toUpperCase();
      const isReply = /\breply\b/i.test(text);
      if (
        !commentId ||
        !commentBody ||
        commentBody.length > 300 ||
        commentHashtags.length > 4 ||
        commentUrls.length > 1 ||
        isAllCaps
      ) {
        needsClarification = isReply
          ? "To reply, provide the numeric Instagram comment ID and the exact reply text (for example: reply to comment 123456789 saying Thanks for sharing)."
          : "To comment, provide the numeric Instagram media ID and text of 300 characters or fewer (maximum 4 hashtags and 1 URL; avoid all-caps comments). Nothing has been posted.";
        continue;
      }
      steps.push({
        id: "step_" + (++i),
        title: isReply ? "Reply to Instagram comment" : "Post Instagram comment",
        toolkit: "instagram",
        toolSlug: isReply ? "INSTAGRAM_POST_IG_COMMENT_REPLIES" : "INSTAGRAM_POST_IG_MEDIA_COMMENTS",
        args: isReply
          ? { comment_id: commentId, message: commentBody }
          : { ig_media_id: commentId, message: commentBody },
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (
      write &&
      app.slug === "instagram" &&
      /\b(dm|direct message|conversation|inbox)\b/i.test(text)
    ) {
      const recipientId = text.match(/([0-9]{8,30})/)?.[1] || "";
      const bodyMatch =
        text.match(/\bsaying\s+([\s\S]+)$/i) ||
        text.match(/\b(?:text|message)\s*[:：]\s*([\s\S]+)$/i);
      const dmText = (bodyMatch?.[1] || "").trim().replace(/^["']|["']$/g, "").slice(0, 1000);
      if (!recipientId || !dmText || new TextEncoder().encode(dmText).length > 1000) {
        needsClarification = "To send an Instagram DM, provide the recipient's numeric Instagram-scoped ID from an existing conversation and the exact message. Instagram cannot start a new conversation, and replies are limited by Meta's messaging window.";
        continue;
      }
      steps.push({
        id: "step_" + (++i),
        title: "Send Instagram direct message",
        toolkit: "instagram",
        toolSlug: "INSTAGRAM_SEND_TEXT_MESSAGE",
        args: { recipient_id: recipientId, text: dmText },
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (
      write &&
      app.slug === "instagram" &&
      /\b(reel|story|stories|carousel)\b/i.test(text)
    ) {
      needsClarification = "This Instagram chat currently supports single-photo feed posts. Reels, Stories, and carousels are not enabled in this workflow yet. Nothing has been uploaded or published.";
      continue;
    }

    if (
      write &&
      app.slug === "instagram" &&
      /\b(post|publish|share|upload|feed)\b/i.test(text) &&
      !/\b(comment|reply|dm|direct message)\b/i.test(text)
    ) {
      const captionMatch = text.match(/\bcaption\s*[:：]\s*([\s\S]+)$/i);
      const caption = (captionMatch?.[1] || params.draftedCaption || "")
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 2200);
      if (!params.mediaAttachment) {
        needsClarification = "Attach one JPEG photo to create an Instagram post. Nothing has been uploaded or published.";
        continue;
      }
      if (!caption) {
        needsClarification = "Your photo is ready. Add the caption you want to publish (or ask me to draft one first). Nothing has been uploaded or published.";
        continue;
      }
      const hashtags = caption.match(/#[\p{L}\p{N}_]+/gu) || [];
      if (hashtags.length > 30) {
        needsClarification = "Instagram allows up to 30 hashtags per caption. Remove a few hashtags and try again.";
        continue;
      }
      const createId = "step_" + (++i);
      steps.push({
        id: createId,
        title: "Prepare Instagram photo post",
        toolkit: "instagram",
        toolSlug: "INSTAGRAM_POST_IG_USER_MEDIA",
        args: {
          ig_user_id: "me",
          caption,
          ...(params.draftedAltText ? { alt_text: params.draftedAltText.slice(0, 1000) } : {}),
          image_file: params.mediaAttachment,
        },
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      steps.push({
        id: "step_" + (++i),
        title: "Publish Instagram photo",
        toolkit: "instagram",
        toolSlug: "INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH",
        args: {
          ig_user_id: "me",
          creation_id: "__FROM_PREVIOUS_INSTAGRAM_CONTAINER__",
          max_wait_seconds: 60,
          poll_interval_seconds: 3,
        },
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [createId],
        status: "pending",
      });
      continue;
    }

    if (write && isMarketingConnector(app.slug) && (app.slug !== "hubspot" || isHubSpotMarketingIntent(text))) {
      const action = getMarketingAction(text);
      if (action === "unknown" || action === "read") {
        needsClarification = "Tell me whether you want to create/update a campaign, send a campaign, change a budget/bid, pause a campaign, manage a subscriber or submit a sitemap. Drafting and analytics reviews stay in chat.";
        continue;
      }
      if (app.slug === "googleanalytics") {
        needsClarification = "Google Analytics is read-only in this workflow. I won't change tracking, properties or events.";
        continue;
      }
      if (app.slug === "googlesearchconsole" && action !== "submit") {
        needsClarification = "Google Search Console supports read-only inspection and approved sitemap submission only in this workflow.";
        continue;
      }
      const ranked = [...tools].sort((a, b) =>
        scoreMarketingTool(app.slug, text, b) - scoreMarketingTool(app.slug, text, a)
      );
      const tool = ranked[0];
      if (!tool || scoreMarketingTool(app.slug, text, tool) < 55) {
        needsClarification = "This connected marketing account did not expose a matching live action. I won't guess audiences, campaign IDs, ad accounts or property IDs.";
        continue;
      }
      const prepared = buildMarketingToolArgs(text, tool, app.slug);
      if (!prepared.schemaAvailable) {
        needsClarification = "I found a possible marketing action, but its live input schema could not be verified. Nothing has been sent or changed.";
        continue;
      }
      if (prepared.missingRequired.length) {
        needsClarification = "Before I prepare this marketing action, I need: " + prepared.missingRequired.join(", ") + ". Nothing has been sent, published or spent.";
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool.name,
        toolkit: app.slug,
        toolSlug: tool.slug,
        args: prepared.args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (write && isDataFormsConnector(app.slug)) {
      const action = getDataFormsAction(text, app.slug);
      if (action === "unknown" || action === "read") {
        needsClarification = "Tell me whether you want to create or update a record/form/task, share or upload a file, schedule an event, or make a database change. Data analysis and drafts stay in chat.";
        continue;
      }
      const ranked = [...tools].sort((a, b) =>
        scoreDataFormsTool(app.slug, text, b) - scoreDataFormsTool(app.slug, text, a)
      );
      const tool = ranked[0];
      if (!tool || scoreDataFormsTool(app.slug, text, tool) < 55) {
        needsClarification = "This data connection did not expose a matching live action. I won't guess a query, resource ID, file destination or booking tool.";
        continue;
      }
      const prepared = buildDataFormsToolArgs(text, tool, app.slug);
      if (!prepared.schemaAvailable) {
        needsClarification = "I found a possible data action, but its live input schema could not be verified. Nothing was run or changed.";
        continue;
      }
      if (prepared.missingRequired.length) {
        needsClarification = "Before I prepare this data action, I need: " + prepared.missingRequired.join(", ") + ". Nothing was run, uploaded or changed.";
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool.name,
        toolkit: app.slug,
        toolSlug: tool.slug,
        args: prepared.args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (write && isEcommerceConnector(app.slug)) {
      const action = getEcommerceAction(text);
      if (action === "unknown" || action === "read") {
        needsClarification = "Tell me whether you want to create/update a product, change stock, fulfill an order, issue a refund or cancel an order. Product copy and store analysis stay in chat.";
        continue;
      }
      const ranked = [...tools].sort((a, b) =>
        scoreEcommerceTool(app.slug, text, b) - scoreEcommerceTool(app.slug, text, a)
      );
      const tool = ranked[0];
      if (!tool || scoreEcommerceTool(app.slug, text, tool) < 55) {
        needsClarification = "This store connection did not expose a matching live action. I won't guess a product, SKU, order or fulfillment tool.";
        continue;
      }
      const prepared = buildEcommerceToolArgs(text, tool, app.slug);
      if (!prepared.schemaAvailable) {
        needsClarification = "I found a possible store action, but its live input schema could not be verified. Nothing was changed.";
        continue;
      }
      if (prepared.missingRequired.length) {
        needsClarification = "Before I prepare this store action, I need: " + prepared.missingRequired.join(", ") + ". Nothing was changed or sent.";
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool.name,
        toolkit: app.slug,
        toolSlug: tool.slug,
        args: prepared.args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (write && isCustomerSupportConnector(app.slug)) {
      const action = getCustomerSupportAction(text);
      if (action === "unknown" || action === "read") {
        needsClarification = "Tell me whether you want to reply to a ticket, create a support ticket, assign it, change its status/priority, add a tag, close it or reopen it. Drafting and ticket analysis stay in chat.";
        continue;
      }
      const ranked = [...tools].sort((a, b) =>
        scoreCustomerSupportTool(app.slug, text, b) - scoreCustomerSupportTool(app.slug, text, a)
      );
      const tool = ranked[0];
      if (!tool || scoreCustomerSupportTool(app.slug, text, tool) < 55) {
        needsClarification = "This support connection did not expose a matching live action. I won't guess a tool or target ticket.";
        continue;
      }
      const prepared = buildCustomerSupportToolArgs(text, tool);
      if (!prepared.schemaAvailable) {
        needsClarification = "I found a possible support action, but its live input schema could not be verified. Nothing was sent or changed.";
        continue;
      }
      if (prepared.missingRequired.length) {
        needsClarification = "Before I prepare this support action, I need: " + prepared.missingRequired.join(", ") + ". Nothing was sent or changed.";
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool.name,
        toolkit: app.slug,
        toolSlug: tool.slug,
        args: prepared.args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (write && isCommunicationConnector(app.slug)) {
      const action = getCommunicationAction(text);
      if (action === "unknown" || action === "read") {
        needsClarification = "Tell me whether you want to send an email/message, make a call, invite someone, schedule a meeting, update or delete a specific communication resource. Drafting stays in chat.";
        continue;
      }
      if (/\b(bulk|mass|broadcast|everyone|all contacts|all members|all users)\b/i.test(text)) {
        needsClarification = "Bulk messaging and mass invites are not supported. Specify one recipient, channel or meeting.";
        continue;
      }
      if (["send", "message"].includes(action) && ["sendgrid", "mailgun", "resend"].includes(app.slug) &&
          !/\b(?:recipient )?opt[- ]in\s*[:=]\s*(?:confirmed|yes|true)\b/i.test(text)) {
        needsClarification = "Confirm that this recipient opted in to receive this email before I prepare a send.";
        continue;
      }
      const ranked = [...tools].sort((a, b) =>
        scoreCommunicationTool(app.slug, text, b) - scoreCommunicationTool(app.slug, text, a)
      );
      const tool = ranked[0];
      if (!tool || scoreCommunicationTool(app.slug, text, tool) < 55) {
        needsClarification = "This connected communication account did not expose a matching live action. I won't guess recipients, phone numbers, chat IDs or meeting IDs.";
        continue;
      }
      const prepared = buildCommunicationToolArgs(text, tool, app.slug);
      if (!prepared.schemaAvailable) {
        needsClarification = "I found a possible communication action, but its live input schema could not be verified. Nothing has been sent or scheduled.";
        continue;
      }
      if (prepared.missingRequired.length) {
        needsClarification = "Before I prepare this communication action, I need: " + prepared.missingRequired.join(", ") + ". Nothing has been sent, posted or called.";
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool.name,
        toolkit: app.slug,
        toolSlug: tool.slug,
        args: prepared.args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (write && isProductivityConnector(app.slug)) {
      const action = getProductivityAction(text);
      if (action === "unknown" || action === "read") {
        needsClarification = "Tell me whether you want to send an email/message, create or update a file/page/record, schedule an event, share a resource or delete a specific item. Drafting stays in chat and does not send or save anything externally.";
        continue;
      }
      if (/\b(bulk|mass|all records|all rows|entire spreadsheet|every contact|send to everyone|send to all)\b/i.test(text)) {
        needsClarification = "Bulk operations are not enabled in this workflow. Specify one bounded record, message, event, file or cell range.";
        continue;
      }
      const ranked = [...tools].sort((a, b) =>
        scoreProductivityTool(app.slug, text, b) - scoreProductivityTool(app.slug, text, a)
      );
      const tool = ranked[0];
      if (!tool || scoreProductivityTool(app.slug, text, tool) < 55) {
        needsClarification = "This connected productivity account did not expose a matching live action. I won't guess recipients, file IDs, page IDs, event IDs or table fields.";
        continue;
      }
      const prepared = buildProductivityToolArgs(text, tool, app.slug);
      if (!prepared.schemaAvailable) {
        needsClarification = "I found a possible productivity action, but its live input schema could not be verified. Nothing has been sent or changed.";
        continue;
      }
      if (prepared.missingRequired.length) {
        needsClarification = "Before I prepare this productivity action, I need: " + prepared.missingRequired.join(", ") + ". Nothing has been sent or changed.";
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool.name,
        toolkit: app.slug,
        toolSlug: tool.slug,
        args: prepared.args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (write && isDeveloperConnector(app.slug)) {
      const action = getDeveloperAction(text);
      if (action === "unknown" || action === "read") {
        needsClarification = "Tell me whether you want to create/update an issue or pull request, comment, merge, run a pipeline/test, deploy, roll back, or change a specific resource. Drafting and code review stay in chat.";
        continue;
      }
      if (/\b(environment variables?|env vars?|secrets?|tokens?|api keys?|credentials?|private keys?)\b/i.test(text)) {
        needsClarification = "Secret and environment-variable changes are not available in this workflow. Manage them in the provider's secure settings; do not paste secret values here.";
        continue;
      }
      const ranked = [...tools].sort((a, b) =>
        scoreDeveloperTool(app.slug, text, b) - scoreDeveloperTool(app.slug, text, a)
      );
      const tool = ranked[0];
      if (!tool || scoreDeveloperTool(app.slug, text, tool) < 55) {
        needsClarification = "This connected developer account did not expose a matching live action. I won't guess a repository, project, deployment or tool ID.";
        continue;
      }
      const prepared = buildDeveloperToolArgs(text, tool);
      if (!prepared.schemaAvailable) {
        needsClarification = "I found a possible developer action, but its live input schema could not be verified. Nothing has been changed.";
        continue;
      }
      if (prepared.missingRequired.length) {
        needsClarification = "Before I prepare this developer action, I need: " + prepared.missingRequired.join(", ") + ". Nothing has been changed or deployed.";
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool.name,
        toolkit: app.slug,
        toolSlug: tool.slug,
        args: prepared.args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (write && isSocialConnector(app.slug) && app.slug !== "instagram") {
      const action = getSocialAction(text);
      if (action === "unknown" || action === "read") {
        needsClarification = "Tell me whether you want to publish/schedule a post, comment, reply, send a direct message, update or delete a specific item. Drafting and brainstorming stay in chat and do not publish anything.";
        continue;
      }
      const ranked = [...tools].sort((a, b) =>
        scoreSocialTool(app.slug, text, b) - scoreSocialTool(app.slug, text, a)
      );
      const tool = ranked[0];
      if (!tool || scoreSocialTool(app.slug, text, tool) < 55) {
        needsClarification = "This connected social account did not expose a matching live action for that operation. I won't guess a provider tool or switch to another connector.";
        continue;
      }
      const prepared = buildSocialToolArgs(text, tool, app.slug);
      if (!prepared.schemaAvailable) {
        needsClarification = "I found a possible social action, but its live input schema could not be verified. Nothing has been staged.";
        continue;
      }
      if (prepared.missingRequired.length) {
        needsClarification = "Before I prepare this social action, I need: " + prepared.missingRequired.join(", ") + ". Nothing has been published or sent.";
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool.name,
        toolkit: app.slug,
        toolSlug: tool.slug,
        args: prepared.args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (write && isAiConnector(app.slug)) {
      const action = getAiAction(text);
      if (action === "unknown" || action === "read") {
        needsClarification = "Tell me which operation to run through this AI provider (for example, generate an image, synthesize speech, transcribe audio, create embeddings, or run a model). A normal writing draft stays in chat and does not start a paid provider job.";
        continue;
      }
      const ranked = [...tools].sort((a, b) =>
        scoreAiTool(app.slug, text, b) - scoreAiTool(app.slug, text, a)
      );
      const tool = ranked[0];
      if (!tool || scoreAiTool(app.slug, text, tool) < 50) {
        needsClarification = "This connected provider did not expose a matching live action for that operation. I won't guess a model, version, endpoint or tool name.";
        continue;
      }
      const prepared = buildAiToolArgs(text, tool);
      if (!prepared.schemaAvailable) {
        needsClarification = "I found a possible provider action, but its live input schema could not be verified. Nothing has been submitted.";
        continue;
      }
      if (prepared.missingRequired.length) {
        needsClarification = "Before I prepare this provider job, I need: " + prepared.missingRequired.join(", ") + ". Nothing has been submitted.";
        continue;
      }
      if (app.slug === "elevenlabs" && /voice clone|clone (?:my|this) voice|voice cloning/i.test(text) &&
          !/\b(i have permission|i own this voice|i have the speaker's consent|the speaker consented)\b/i.test(text)) {
        needsClarification = "Voice cloning needs explicit confirmation that you own the voice or have the speaker's permission. No voice job was submitted.";
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool.name,
        toolkit: app.slug,
        toolSlug: tool.slug,
        args: prepared.args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (write && isCrmConnector(app.slug)) {
      const action = getCrmAction(text);
      const entity = getCrmEntity(app.slug, text);
      if (action === "import") {
        needsClarification = "I can inspect a CSV/JSON file and prepare a field mapping, but bulk import is not staged until this CRM exposes a verified import action. No records were created or changed.";
        continue;
      }
      if (action === "unknown" || action === "read") {
        needsClarification = "Tell me which CRM record to create, update, or delete (for example, create a contact, update a deal, or delete a lead). Sending messages and changing records are separate actions.";
        continue;
      }
      if (!entity) {
        needsClarification = "Which CRM record type should I work with? Specify a contact, lead, company/account, deal/opportunity, task, or another record type supported by this app.";
        continue;
      }
      const ranked = [...tools].sort((a, b) => scoreCrmTool(app.slug, text, b) - scoreCrmTool(app.slug, text, a));
      const tool = ranked[0];
      if (!tool || scoreCrmTool(app.slug, text, tool) < 40) {
        needsClarification = "This connected CRM did not expose a matching " + action + " action for " + entity + ". I won't guess an API action. Check the connection's permissions or choose a supported record action.";
        continue;
      }
      const prepared = buildCrmToolArgs(app.slug, text, tool);
      if (!prepared.schemaAvailable) {
        needsClarification = "I found the CRM action, but its live input fields could not be verified. No action was staged. Please try again after the connection exposes its action fields.";
        continue;
      }
      if (prepared.missingRequired.length) {
        needsClarification = "Before I can prepare this CRM change, I need: " + prepared.missingRequired.join(", ") + ". Nothing has been changed.";
        continue;
      }
      steps.push({
        id: `step_${++i}`,
        title: tool.name,
        toolkit: app.slug,
        toolSlug: tool.slug,
        args: prepared.args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
      continue;
    }

    if (write) {
      const tool = pickWriteTool(app.slug, tools, text);
      const args = buildWriteArgs(app.slug, text);
      steps.push({
        id: `step_${++i}`,
        title: tool ? `${tool.name}` : `Write to ${app.name || app.slug}`,
        toolkit: app.slug,
        toolSlug: tool?.slug,
        args,
        requiresConnection: true,
        requiresApproval: true,
        readOnly: false,
        dependsOn: [],
        status: "pending",
      });
    }
  }

  if (!steps.length && connected.size && isReadIntent(text)) {
    for (const slug of Array.from(connected).slice(0, 2)) {
      steps.push({
        id: `step_${++i}`,
        title: `Read from ${slug}`,
        toolkit: slug,
        toolSlug: getReadFallback(slug)?.slug,
        args: {},
        requiresConnection: true,
        requiresApproval: false,
        readOnly: true,
        dependsOn: [],
        status: "pending",
      });
    }
  }

  const canRunDirectly =
    steps.length > 0 &&
    missingApps.length === 0 &&
    steps.every((s) => s.toolSlug && connected.has(s.toolkit));

  let objective = text.slice(0, 240) || "Complete the requested work";
  if (missingApps.length) objective = `${objective} (connect: ${missingApps.join(", ")})`;
  else if (steps.some((s) => s.toolSlug && !s.readOnly))
    objective = `${objective} (writes need approval)`;

  return { objective, steps, missingApps, canRunDirectly, needsClarification };
}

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
  });
  const crmWrite = plan.steps.find((step) => isCrmConnector(step.toolkit) && !step.readOnly && step.args);
  if (crmWrite?.args) {
    const previewFields = Object.entries(crmWrite.args)
      .filter(([key, value]) => value !== undefined && value !== null && typeof value !== "object" && !/token|secret|password/i.test(key))
      .slice(0, 10)
      .map(([key, value]) => key.replace(/_/g, " ") + ": " + String(value));
    if (previewFields.length) lines.push("\nCRM record preview:\n" + previewFields.join("\n"));
  }
  const aiJob = plan.steps.find((step) => isAiConnector(step.toolkit) && !step.readOnly && step.args);
  if (aiJob?.args) {
    const previewFields = Object.entries(aiJob.args)
      .flatMap(([key, value]) => {
        if (/token|secret|password|api.?key/i.test(key) || value === undefined || value === null) return [];
        if (typeof value === "object" && !Array.isArray(value)) {
          return Object.entries(value as Record<string, unknown>)
            .filter(([childKey, childValue]) => !/token|secret|password|api.?key/i.test(childKey) && childValue !== undefined && childValue !== null && typeof childValue !== "object")
            .map(([childKey, childValue]) => key + "." + childKey + ": " + String(childValue).slice(0, 500));
        }
        if (typeof value === "object") return [];
        return [key.replace(/_/g, " ") + ": " + String(value).slice(0, 500)];
      })
      .slice(0, 12);
    lines.push("AI provider job preview:");
    lines.push("Provider: " + aiJob.toolkit);
    lines.push("Action: " + (aiJob.toolSlug || aiJob.title));
    if (previewFields.length) lines.push(previewFields.join("\n"));
    lines.push("This provider operation may consume paid credits. Review and approve it in Activity before it runs.");
  }
  const marketingWrite = plan.steps.find((step) => isMarketingConnector(step.toolkit) && !step.readOnly && step.args);
  if (marketingWrite?.args) {
    const previewFields = Object.entries(marketingWrite.args)
      .filter(([key, value]) => value !== undefined && value !== null && typeof value !== "object" && !/token|secret|password|api.?key|credential/i.test(key))
      .slice(0, 14)
      .map(([key, value]) => key.replace(/_/g, " ") + ": " + String(value).slice(0, 500));
    lines.push("Marketing action preview:");
    lines.push("Provider: " + marketingWrite.toolkit);
    lines.push("Action: " + (marketingWrite.toolSlug || marketingWrite.title));
    if (previewFields.length) lines.push(previewFields.join("\n"));
    lines.push("Review audience, consent, campaign content, targeting and exact budget. Nothing is sent or spent until you approve in Activity.");
  }
  const dataWrite = plan.steps.find((step) => isDataFormsConnector(step.toolkit) && !step.readOnly && step.args);
  if (dataWrite?.args) {
    const previewFields = Object.entries(dataWrite.args)
      .filter(([key, value]) => value !== undefined && value !== null && typeof value !== "object" && !/token|secret|password|api.?key|credential|authorization/i.test(key))
      .slice(0, 14)
      .map(([key, value]) => key.replace(/_/g, " ") + ": " + String(value).slice(0, 500));
    lines.push("Data & forms action preview:");
    lines.push("Provider: " + dataWrite.toolkit);
    lines.push("Action: " + (dataWrite.toolSlug || dataWrite.title));
    if (previewFields.length) lines.push(previewFields.join("\n"));
    lines.push("Review exact query/resource, recipient, destination, event time or task details. Nothing is run, uploaded, shared or scheduled until you approve in Activity.");
  }
  const ecommerceWrite = plan.steps.find((step) => isEcommerceConnector(step.toolkit) && !step.readOnly && step.args);
  if (ecommerceWrite?.args) {
    const previewFields = Object.entries(ecommerceWrite.args)
      .filter(([key, value]) => value !== undefined && value !== null && typeof value !== "object" && !/token|secret|password|api.?key|credential|card|payment/i.test(key))
      .slice(0, 14)
      .map(([key, value]) => key.replace(/_/g, " ") + ": " + String(value).slice(0, 500));
    lines.push("E-commerce action preview:");
    lines.push("Store: " + ecommerceWrite.toolkit);
    lines.push("Action: " + (ecommerceWrite.toolSlug || ecommerceWrite.title));
    if (previewFields.length) lines.push(previewFields.join("\n"));
    lines.push("Review exact product/order, variant, location, amount, currency and shipment details. Nothing is published, shipped, refunded or changed until you approve in Activity.");
  }
  const supportWrite = plan.steps.find((step) => isCustomerSupportConnector(step.toolkit) && !step.readOnly && step.args);
  if (supportWrite?.args) {
    const previewFields = Object.entries(supportWrite.args)
      .filter(([key, value]) => value !== undefined && value !== null && typeof value !== "object" && !/token|secret|password|api.?key|credential/i.test(key))
      .slice(0, 14)
      .map(([key, value]) => key.replace(/_/g, " ") + ": " + String(value).slice(0, 500));
    lines.push("Customer support action preview:");
    lines.push("Provider: " + supportWrite.toolkit);
    lines.push("Action: " + (supportWrite.toolSlug || supportWrite.title));
    if (previewFields.length) lines.push(previewFields.join("\n"));
    lines.push("Review the exact ticket/conversation, public reply or private note visibility, and message content. Nothing is sent or changed until you approve in Activity.");
  }
  const communicationWrite = plan.steps.find((step) => isCommunicationConnector(step.toolkit) && !step.readOnly && step.args);
  if (communicationWrite?.args) {
    const previewFields = Object.entries(communicationWrite.args)
      .filter(([key, value]) => value !== undefined && value !== null && typeof value !== "object" && !/token|secret|password|api.?key|credential/i.test(key))
      .slice(0, 14)
      .map(([key, value]) => key.replace(/_/g, " ") + ": " + String(value).slice(0, 500));
    lines.push("Communication action preview:");
    lines.push("Provider: " + communicationWrite.toolkit);
    lines.push("Action: " + (communicationWrite.toolSlug || communicationWrite.title));
    if (previewFields.length) lines.push(previewFields.join("\n"));
    lines.push("Review recipient consent, channel, meeting details and exact content. Nothing is sent or scheduled until you approve in Activity.");
  }
  const productivityWrite = plan.steps.find((step) => isProductivityConnector(step.toolkit) && !step.readOnly && step.args);
  if (productivityWrite?.args) {
    const previewFields = Object.entries(productivityWrite.args)
      .filter(([key, value]) => value !== undefined && value !== null && typeof value !== "object" && !/token|secret|password|api.?key|credential/i.test(key))
      .slice(0, 14)
      .map(([key, value]) => key.replace(/_/g, " ") + ": " + String(value).slice(0, 500));
    lines.push("Productivity action preview:");
    lines.push("Provider: " + productivityWrite.toolkit);
    lines.push("Action: " + (productivityWrite.toolSlug || productivityWrite.title));
    if (previewFields.length) lines.push(previewFields.join("\n"));
    lines.push("Review recipients, resources and exact content. Nothing is sent or changed until you approve in Activity.");
  }
  const developerWrite = plan.steps.find((step) => isDeveloperConnector(step.toolkit) && !step.readOnly && step.args);
  if (developerWrite?.args) {
    const previewFields = Object.entries(developerWrite.args)
      .filter(([key, value]) => value !== undefined && value !== null && typeof value !== "object" && !/token|secret|password|api.?key|credential|private.?key/i.test(key))
      .slice(0, 12)
      .map(([key, value]) => key.replace(/_/g, " ") + ": " + String(value).slice(0, 500));
    lines.push("Developer action preview:");
    lines.push("Provider: " + developerWrite.toolkit);
    lines.push("Action: " + (developerWrite.toolSlug || developerWrite.title));
    if (previewFields.length) lines.push(previewFields.join("\n"));
    lines.push("This changes a developer resource or runs an external job. Review and explicitly approve it in Activity before execution.");
  }
  const socialWrite = plan.steps.find((step) => isSocialConnector(step.toolkit) && step.toolkit !== "instagram" && !step.readOnly && step.args);
  if (socialWrite?.args) {
    const previewFields = Object.entries(socialWrite.args)
      .filter(([key, value]) => value !== undefined && value !== null && typeof value !== "object" && !/token|secret|password|api.?key/i.test(key))
      .slice(0, 12)
      .map(([key, value]) => key.replace(/_/g, " ") + ": " + String(value).slice(0, 500));
    lines.push("Social action preview:");
    lines.push("Platform: " + socialWrite.toolkit);
    lines.push("Action: " + (socialWrite.toolSlug || socialWrite.title));
    if (previewFields.length) lines.push(previewFields.join("\n"));
    lines.push("Nothing will be published, sent or changed until you approve this exact action in Activity.");
  }
  const instagramPrepare = plan.steps.find(
    (step) => step.toolSlug === "INSTAGRAM_POST_IG_USER_MEDIA"
  );
  if (instagramPrepare?.args) {
    const caption = String(instagramPrepare.args.caption || "");
    const image = instagramPrepare.args.image_file as { name?: string } | undefined;
    if (image?.name) lines.push(`\\nPhoto: ${image.name}`);
    if (caption) lines.push(`Caption preview:\\n${caption}`);
    const altText = String(instagramPrepare.args.alt_text || "");
    if (altText) lines.push(`Alt text preview: ${altText}`);
  }
  if (plan.missingApps.length) {
    lines.push(
      `\nConnect first: ${plan.missingApps.join(", ")}. Open Connections and search for them by name.`
    );
  }
  if (plan.steps.some((s) => s.requiresApproval)) {
    lines.push("\nWrites need your approval before anything is sent or created.");
  } else if (plan.canRunDirectly) {
    lines.push("\nNothing has run yet. Say “run it” or “approve” to execute these steps for real.");
  }
  return lines.join("\n");
}
