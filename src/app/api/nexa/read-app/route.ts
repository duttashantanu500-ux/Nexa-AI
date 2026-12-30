import { NextRequest, NextResponse } from "next/server";
import {
  listUserAccounts,
  isFullyConnected,
} from "@/lib/composio/accounts";
import {
  composioConfigured,
  composioUserId,
  executeComposioTool,
} from "@/lib/composio/client";
import { discoverToolsForToolkit } from "@/lib/nexa/capabilityDiscovery";
import { verifyToolResult } from "@/lib/nexa/verifyResult";
import { formatToolResult } from "@/lib/composio/formatToolResult";
import { requireAuthUser } from "@/lib/apiAuth";
import { getLaunchIntegration } from "@/lib/composio/launchIntegrations";
import { buildCrmReadArgs, getCrmAction, getCrmEntity, isCrmConnector, scoreCrmTool } from "@/lib/nexa/crmConnectors";
import { buildAiToolArgs, getAiAction, isAiConnector, scoreAiTool } from "@/lib/nexa/aiConnectors";
import { buildSocialToolArgs, getSocialAction, isSocialConnector, scoreSocialTool } from "@/lib/nexa/socialConnectors";
import { buildDeveloperToolArgs, getDeveloperAction, isDeveloperConnector, scoreDeveloperTool, redactDeveloperOutput } from "@/lib/nexa/developerConnectors";
import { buildProductivityToolArgs, getProductivityAction, isProductivityConnector, scoreProductivityTool } from "@/lib/nexa/productivityConnectors";
import { buildCommunicationToolArgs, getCommunicationAction, isCommunicationConnector, scoreCommunicationTool } from "@/lib/nexa/communicationConnectors";
import { buildMarketingToolArgs, getMarketingAction, isHubSpotMarketingIntent, isMarketingConnector, scoreMarketingTool } from "@/lib/nexa/marketingConnectors";
import { getReadFallback } from "@/lib/nexa/toolkitFallbacks";
import { buildCustomerSupportToolArgs, getCustomerSupportAction, isCustomerSupportConnector, scoreCustomerSupportTool } from "@/lib/nexa/customerSupportConnectors";
import { buildEcommerceToolArgs, getEcommerceAction, isEcommerceConnector, scoreEcommerceTool } from "@/lib/nexa/ecommerceConnectors";
import { buildDataFormsToolArgs, getDataFormsAction, isDataFormsConnector, scoreDataFormsTool } from "@/lib/nexa/dataFormsConnectors";
import { resolveToolArgs } from "@/lib/nexa/resolveArgs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Treat every mutating provider action as unsafe on the automatic read path. */
function isMutatingToolSlug(slug: string): boolean {
  return /(?:^|[_-])(send|create|post|delete|update|write|publish|invite|revoke|upload|archive|restore|share|unshare|move|rename|edit|modify|comment|reply|schedule|queue|approve|reject|enable|disable|remove|add|insert|execute|run|like|unlike|follow|unfollow|react|vote|subscribe|unsubscribe|block|unblock|pin|unpin|star|unstar|flag|close|assign|transfer|connect|disconnect|start|stop|mark|complete|cancel|merge|qualify|convert|log|record|moderate|deploy|rollback|trigger|push)(?:$|[_-])/i.test(slug);
}

/** Prefer safe read tools; hard-reject write-looking slugs. */
function scoreReadTool(slug: string, name: string, text: string): number {
  const blob = `${slug} ${name}`.toLowerCase();
  let score = 0;
  if (isMutatingToolSlug(slug) || isMutatingToolSlug(name.replace(/\s+/g, "_")))
    return -100;
  if (/list|fetch|get|search|read|find|query|retrieve|show/i.test(blob)) score += 10;
  if (/profile|assistant|cse|admin|settings|watch|batch|label/i.test(blob))
    score -= 15;
  const t = text.toLowerCase();
  if (/^instagram/.test(blob) || /instagram/.test(blob)) {
    if (/recent|latest|my posts|feed|media|photos|reels/.test(t) && /GET_IG_USER_MEDIA|GET_USER_MEDIA/i.test(blob)) score += 45;
    if (/profile|account info|username|followers/.test(t) && /GET_USER_INFO/i.test(blob)) score += 45;
    if (/insight|analytics|reach|engagement/.test(t) && /GET_USER_INSIGHTS|GET_IG_MEDIA_INSIGHTS/i.test(blob)) score += 45;
    if (/comments/.test(t) && /GET_IG_MEDIA_COMMENTS|GET_POST_COMMENTS/i.test(blob)) score += 45;
    if (/direct message|conversations/.test(t) && /LIST_ALL_CONVERSATIONS|GET_PAGE_CONVERSATIONS/i.test(blob)) score += 45;
    if (/messages/.test(t) && /LIST_ALL_MESSAGES/i.test(blob)) score += 45;
  }
  for (const term of t.split(/\s+/)) {
    if (term.length > 2 && blob.includes(term)) score += 2;
  }
  return score;
}

async function readBoundedJson(req: NextRequest, maxBytes: number): Promise<Record<string, unknown> | null> {
  if (!req.body) return {};
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let raw = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  try {
    const parsed: unknown = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

const KNOWN: Record<string, string> = {
  gmail: "GMAIL_FETCH_EMAILS",
  slack: "SLACK_LIST_CHANNELS",
  notion: "NOTION_SEARCH",
  github: "GITHUB_LIST_REPOS_FOR_AUTHENTICATED_USER",
  outlook: "OUTLOOK_LIST_MESSAGES",
  googlecalendar: "GOOGLECALENDAR_LIST_EVENTS",
  googledrive: "GOOGLEDRIVE_LIST_FILES",
  googlesheets: "GOOGLESHEETS_LIST_SPREADSHEETS",
  airtable: "AIRTABLE_LIST_BASES",
  linear: "LINEAR_LIST_ISSUES",
  asana: "ASANA_GET_TASKS",
  trello: "TRELLO_GET_BOARDS",
  jira: "JIRA_GET_ALL_PROJECTS",
  hubspot: "HUBSPOT_LIST_CONTACTS",
  shopify: "SHOPIFY_GET_PRODUCTS",
};

/**
 * POST /api/nexa/read-app
 * Discover a safe read tool for any connected toolkit and run it.
 */
export async function POST(req: NextRequest) {
  if (!composioConfigured()) {
    return NextResponse.json(
      { ok: false, error: "App connections aren’t available right now." },
      { status: 503 }
    );
  }

  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(declaredLength) && declaredLength > 64 * 1024) {
      return NextResponse.json(
        { ok: false, error: "That request is too large. Shorten the message and try again." },
        { status: 413 }
      );
    }
    const body = await readBoundedJson(req, 64 * 1024);
    if (body === null) {
      return NextResponse.json(
        { ok: false, error: "That request is too large. Shorten the message and try again." },
        { status: 413 }
      );
    }
    const userId = composioUserId(auth.userId);
    const toolkit = String(body.toolkit || "").toLowerCase().trim();
    const integration = getLaunchIntegration(toolkit);
    const message = String(body.message || body.text || "list").trim();
    if (message.length > 8_000) {
      return NextResponse.json(
        { ok: false, error: "That message is too long. Keep it under 8,000 characters." },
        { status: 413 }
      );
    }

    if (!userId) {
      return NextResponse.json(
        { ok: false, error: "Sign in required." },
        { status: 401 }
      );
    }
    if (!toolkit || !integration) {
      return NextResponse.json(
        { ok: false, error: "Choose a supported app chat first." },
        { status: 400 }
      );
    }

    const accounts = await listUserAccounts(userId);
    const active = accounts.filter((a) =>
      isFullyConnected(a.status, a.isDisabled)
    );
    const match = active.find(
      (a) => getLaunchIntegration(String(a.toolkit || ""))?.slug === integration.slug
    );
    if (!match) {
      return NextResponse.json(
        {
          ok: false,
          error: `${toolkit} isn’t connected. Open Connections and search for it.`,
        },
        { status: 403 }
      );
    }

    let toolSlug =
      isCrmConnector(match.toolkit)
        ? ""
        : match.toolkit === "instagram"
          ? ""
          : KNOWN[match.toolkit] || KNOWN[toolkit] || "";
    let args: Record<string, unknown> = {};

    if (isAiConnector(match.toolkit)) {
      if (getAiAction(message) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "AI generation, transcription, embedding, training and fine-tuning jobs must be prepared in this chat and explicitly approved in Activity.",
        }, { status: 403 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreAiTool(match.toolkit, message, b) - scoreAiTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreAiTool(match.toolkit, message, best) < 50) {
        return NextResponse.json({
          ok: false,
          error: "This AI provider did not expose a matching safe read action.",
        }, { status: 404 });
      }
      const prepared = buildAiToolArgs(message, best);
      if (!prepared.schemaAvailable || prepared.missingRequired.length) {
        return NextResponse.json({
          ok: false,
          needsClarification: true,
          error: "This AI provider read action needs: " + prepared.missingRequired.join(", ") + ".",
        }, { status: 400 });
      }
      toolSlug = best.slug;
      args = prepared.args;
    } else if (isDataFormsConnector(match.toolkit)) {
      if (getDataFormsAction(message, match.toolkit) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "Database writes, file changes, sharing, form edits, bookings and task changes must be prepared in this chat and explicitly approved in Activity.",
        }, { status: 403 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreDataFormsTool(match.toolkit, message, b) - scoreDataFormsTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreDataFormsTool(match.toolkit, message, best) < 55) {
        return NextResponse.json({ ok: false, error: "This data connection did not expose a matching safe read action." }, { status: 404 });
      }
      const prepared = buildDataFormsToolArgs(message, best, match.toolkit);
      if (!prepared.schemaAvailable || prepared.missingRequired.length) {
        return NextResponse.json({ ok: false, needsClarification: true, error: "This data read action needs: " + prepared.missingRequired.join(", ") + "." }, { status: 400 });
      }
      toolSlug = best.slug;
      args = prepared.args;
    } else if (isEcommerceConnector(match.toolkit)) {
      if (getEcommerceAction(message) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "Product, price, inventory, fulfillment, refund and order changes must be prepared in this chat and explicitly approved in Activity.",
        }, { status: 403 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreEcommerceTool(match.toolkit, message, b) - scoreEcommerceTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreEcommerceTool(match.toolkit, message, best) < 55) {
        return NextResponse.json({ ok: false, error: "This store connection did not expose a matching safe read action." }, { status: 404 });
      }
      const prepared = buildEcommerceToolArgs(message, best, match.toolkit);
      if (!prepared.schemaAvailable || prepared.missingRequired.length) {
        return NextResponse.json({ ok: false, needsClarification: true, error: "This store read action needs: " + prepared.missingRequired.join(", ") + "." }, { status: 400 });
      }
      toolSlug = best.slug;
      args = prepared.args;
    } else if (isCustomerSupportConnector(match.toolkit)) {
      if (getCustomerSupportAction(message) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "Customer-facing replies, private notes and ticket changes must be prepared in this chat and explicitly approved in Activity.",
        }, { status: 403 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreCustomerSupportTool(match.toolkit, message, b) - scoreCustomerSupportTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreCustomerSupportTool(match.toolkit, message, best) < 55) {
        return NextResponse.json({ ok: false, error: "This support connection did not expose a matching safe read action." }, { status: 404 });
      }
      const prepared = buildCustomerSupportToolArgs(message, best);
      if (!prepared.schemaAvailable || prepared.missingRequired.length) {
        return NextResponse.json({ ok: false, needsClarification: true, error: "This support read action needs: " + prepared.missingRequired.join(", ") + "." }, { status: 400 });
      }
      toolSlug = best.slug;
      args = prepared.args;
    } else if (isMarketingConnector(match.toolkit) && (match.toolkit !== "hubspot" || isHubSpotMarketingIntent(message))) {
      if (getMarketingAction(message) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "Marketing sends, campaigns, budget changes and sitemap submissions must be prepared in this chat and explicitly approved in Activity.",
        }, { status: 403 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreMarketingTool(match.toolkit, message, b) - scoreMarketingTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreMarketingTool(match.toolkit, message, best) < 55) {
        return NextResponse.json({
          ok: false,
          error: "This marketing connection did not expose a matching safe read action.",
        }, { status: 404 });
      }
      const prepared = buildMarketingToolArgs(message, best, match.toolkit);
      if (!prepared.schemaAvailable || prepared.missingRequired.length) {
        return NextResponse.json({
          ok: false,
          needsClarification: true,
          error: "This marketing read action needs: " + prepared.missingRequired.join(", ") + ".",
        }, { status: 400 });
      }
      toolSlug = best.slug;
      args = prepared.args;
    } else if (isCommunicationConnector(match.toolkit)) {
      if (getCommunicationAction(message) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "Communication sends, calls, invites and meeting changes must be prepared in this chat and explicitly approved in Activity.",
        }, { status: 403 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreCommunicationTool(match.toolkit, message, b) - scoreCommunicationTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreCommunicationTool(match.toolkit, message, best) < 55) {
        return NextResponse.json({
          ok: false,
          error: "This communication connection did not expose a matching safe read action.",
        }, { status: 404 });
      }
      const prepared = buildCommunicationToolArgs(message, best, match.toolkit);
      if (!prepared.schemaAvailable || prepared.missingRequired.length) {
        return NextResponse.json({
          ok: false,
          needsClarification: true,
          error: "This communication read action needs: " + prepared.missingRequired.join(", ") + ".",
        }, { status: 400 });
      }
      toolSlug = best.slug;
      args = prepared.args;
    } else if (isProductivityConnector(match.toolkit)) {
      if (getProductivityAction(message) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "Productivity sends, messages, events, file/page/record changes and sharing must be prepared in this chat and explicitly approved in Activity.",
        }, { status: 403 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreProductivityTool(match.toolkit, message, b) - scoreProductivityTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreProductivityTool(match.toolkit, message, best) < 55) {
        return NextResponse.json({
          ok: false,
          error: "This productivity connection did not expose a matching safe read action.",
        }, { status: 404 });
      }
      const prepared = buildProductivityToolArgs(message, best, match.toolkit);
      if (!prepared.schemaAvailable || prepared.missingRequired.length) {
        return NextResponse.json({
          ok: false,
          needsClarification: true,
          error: "This productivity read action needs: " + prepared.missingRequired.join(", ") + ".",
        }, { status: 400 });
      }
      toolSlug = best.slug;
      args = prepared.args;
    } else if (isDeveloperConnector(match.toolkit)) {
      if (/\b(env[_ -]?(?:vars?|variables?)|environment[_ -]?variables?|secrets?|tokens?|api[_ -]?keys?|credentials?|private[_ -]?keys?)\b/i.test(message)) {
        return NextResponse.json({
          ok: false,
          error: "Secret and environment-variable values are never read or displayed in this workflow. Use the provider's secure settings instead.",
        }, { status: 403 });
      }
      if (getDeveloperAction(message) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "Developer changes, comments, merges, pipeline runs, deployments and rollbacks must be prepared in this chat and explicitly approved in Activity.",
        }, { status: 403 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreDeveloperTool(match.toolkit, message, b) - scoreDeveloperTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreDeveloperTool(match.toolkit, message, best) < 55) {
        return NextResponse.json({
          ok: false,
          error: "This developer connection did not expose a matching safe read action.",
        }, { status: 404 });
      }
      const prepared = buildDeveloperToolArgs(message, best);
      if (!prepared.schemaAvailable || prepared.missingRequired.length) {
        return NextResponse.json({
          ok: false,
          needsClarification: true,
          error: "This developer read action needs: " + prepared.missingRequired.join(", ") + ".",
        }, { status: 400 });
      }
      toolSlug = best.slug;
      args = prepared.args;
    } else if (isSocialConnector(match.toolkit) && match.toolkit !== "instagram") {
      if (getSocialAction(message) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "Social posts, comments, replies, messages and moderation must be prepared in the connector chat and explicitly approved in Activity.",
        }, { status: 403 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreSocialTool(match.toolkit, message, b) - scoreSocialTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreSocialTool(match.toolkit, message, best) < 55) {
        return NextResponse.json({
          ok: false,
          error: "This social connection did not expose a matching safe read action.",
        }, { status: 404 });
      }
      const prepared = buildSocialToolArgs(message, best, match.toolkit);
      if (!prepared.schemaAvailable || prepared.missingRequired.length) {
        return NextResponse.json({
          ok: false,
          needsClarification: true,
          error: "This social read action needs: " + prepared.missingRequired.join(", ") + ".",
        }, { status: 400 });
      }
      toolSlug = best.slug;
      args = prepared.args;
    } else if (isAiConnector(match.toolkit)) {
      if (getAiAction(message) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "AI generation, training and other provider jobs must be prepared in this chat and explicitly approved in Activity.",
        }, { status: 403 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreAiTool(match.toolkit, message, b) - scoreAiTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreAiTool(match.toolkit, message, best) < 50) {
        return NextResponse.json({
          ok: false,
          error: "This AI provider did not expose a matching safe read action.",
        }, { status: 404 });
      }
      const prepared = buildAiToolArgs(message, best);
      if (!prepared.schemaAvailable || prepared.missingRequired.length) {
        return NextResponse.json({
          ok: false,
          needsClarification: true,
          error: "This provider read action needs: " + prepared.missingRequired.join(", ") + ".",
        }, { status: 400 });
      }
      toolSlug = best.slug;
      args = prepared.args;
    } else if (isCrmConnector(match.toolkit)) {
      if (getCrmAction(message) !== "read") {
        return NextResponse.json({
          ok: false,
          needsConfirmation: true,
          error: "CRM changes must be prepared in this chat, reviewed, and approved in Activity.",
        }, { status: 403 });
      }
      if (!getCrmEntity(match.toolkit, message)) {
        return NextResponse.json({
          ok: false,
          needsClarification: true,
          error: "Specify which CRM record type to read, such as contacts, leads, companies/accounts, deals/opportunities, or tasks.",
        }, { status: 400 });
      }
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort((a, b) =>
        scoreCrmTool(match.toolkit, message, b) - scoreCrmTool(match.toolkit, message, a)
      );
      const best = ranked[0];
      if (!best || scoreCrmTool(match.toolkit, message, best) < 40) {
        return NextResponse.json({
          ok: false,
          error: "This CRM connection did not expose a matching safe read action for that record type.",
        }, { status: 404 });
      }
      toolSlug = best.slug;
      const prepared = buildCrmReadArgs(message, best);
      if (prepared.missingRequired.length) {
        return NextResponse.json({
          ok: false,
          needsClarification: true,
          error: "This CRM read action needs: " + prepared.missingRequired.join(", ") + ".",
        }, { status: 400 });
      }
      args = prepared.args;
    } else if (!toolSlug) {
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort(
        (a, b) =>
          scoreReadTool(b.slug, b.name, message) -
          scoreReadTool(a.slug, a.name, message)
      );
      const best = ranked[0];
      if (best && scoreReadTool(best.slug, best.name, message) > -5) {
        toolSlug = best.slug;
      } else if (ranked.length) {
        const safe = ranked.find(
          (x) => !isMutatingToolSlug(x.slug)
        );
        if (safe) toolSlug = safe.slug;
      }
    }

    if (!toolSlug) {
      const tools = await discoverToolsForToolkit(match.toolkit, message);
      const ranked = [...tools].sort(
        (a, b) =>
          scoreReadTool(b.slug, b.name, message) -
          scoreReadTool(a.slug, a.name, message)
      );
      const best = ranked[0];
      if (best && scoreReadTool(best.slug, best.name, message) > -5) {
        toolSlug = best.slug;
      } else if (ranked.length) {
        const safe = ranked.find(
          (x) => !isMutatingToolSlug(x.slug)
        );
        if (safe) toolSlug = safe.slug;
      }
    }

    if (!toolSlug) {
      const fallback = getReadFallback(match.toolkit);
      if (fallback && !isMutatingToolSlug(fallback.slug)) {
        toolSlug = fallback.slug;
      }
    }

    if (!toolSlug) {
      return NextResponse.json({
        ok: false,
        error: `${match.toolkit} is connected, but no safe read action was found. Add a step on an employee with the exact action you need.`,
      });
    }

    if (isMutatingToolSlug(toolSlug)) {
      return NextResponse.json(
        {
          ok: false,
          needsConfirmation: true,
          error:
            "That action changes data. Say “approve” after planning it, or run it on an employee.",
          toolSlug,
          toolkit: match.toolkit,
        },
        { status: 403 }
      );
    }

    if (toolSlug === "GMAIL_FETCH_EMAILS") args.max_results = 10;
    if (toolSlug === "NOTION_SEARCH") args.query = "";
    if (/^INSTAGRAM_GET_IG_USER_MEDIA$|^INSTAGRAM_GET_USER_MEDIA$/i.test(toolSlug)) {
      args.ig_user_id = "me";
      args.fields = "id,media_type,media_url,permalink,caption,timestamp,like_count,comments_count";
      args.limit = 10;
    }
    if (/^INSTAGRAM_GET_USER_INFO$/i.test(toolSlug)) args.ig_user_id = "me";
    if (/^INSTAGRAM_GET_USER_INSIGHTS$/i.test(toolSlug)) {
      args.ig_user_id = "me";
      args.metric = /follower/i.test(message) ? "follower_count" : "reach,profile_views";
      args.period = "day";
    }
    if (/^INSTAGRAM_GET_IG_USER_CONTENT_PUBLISHING_LIMIT$/i.test(toolSlug)) {
      args.ig_user_id = "me";
    }
    if (/^INSTAGRAM_LIST_ALL_CONVERSATIONS$/i.test(toolSlug)) {
      args.user_id = "me";
      args.limit = 25;
      args.fields = "id,participants,updated_time";
    }

    const resolved = await resolveToolArgs({
      userId,
      toolkit: match.toolkit,
      toolSlug,
      message,
      args,
    });
    const result = await executeComposioTool({
      toolSlug,
      userId,
      arguments: resolved.args,
      connectedAccountId: match.id,
    });

    const verified = verifyToolResult({
      transportOk: result.ok,
      transportError: result.error,
      data: result.data,
      toolSlug,
    });

    if (!result.ok || verified.status === "failed") {
      const safeFailureSummary = isDeveloperConnector(match.toolkit)
        ? String(redactDeveloperOutput(verified.summary) || "")
        : verified.summary;
      const instagramAccountHelp =
        match.toolkit === "instagram" &&
        /unsupported|personal account|business account|creator account|account type/i.test(verified.summary)
          ? " Instagram connections require a Business or Creator account linked through Meta."
          : "";
      const instagramCommentsHelp =
        match.toolkit === "instagram" &&
        /instagram_manage_comments|permission|scope/i.test(verified.summary) &&
        /COMMENT/i.test(toolSlug)
          ? " Comment access needs Meta comment-management permission on this connection."
          : "";
      const instagramMessagesHelp =
        match.toolkit === "instagram" &&
        /instagram_business_manage_messages|permission|scope/i.test(verified.summary) &&
        /MESSAGE|CONVERSATION/i.test(toolSlug)
          ? " Inbox access needs Meta messaging permission on this connection."
          : "";
      return NextResponse.json({
        ok: false,
        status: "failed",
        error: `${safeFailureSummary}${instagramAccountHelp}${instagramCommentsHelp}${instagramMessagesHelp}`,
        toolSlug,
        toolkit: match.toolkit,
      });
    }

    const safeData = isDeveloperConnector(match.toolkit) ? redactDeveloperOutput(result.data) : result.data;
    const safeSummary = isDeveloperConnector(match.toolkit)
      ? String(redactDeveloperOutput(verified.summary) || "")
      : verified.summary;
    return NextResponse.json({
      ok: true,
      status: verified.status,
      summary: safeSummary,
      formatted: formatToolResult(safeData),
      toolSlug,
      toolkit: match.toolkit,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not read that app." },
      { status: 500 }
    );
  }
}
