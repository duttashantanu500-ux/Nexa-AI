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

function scoreReadTool(slug: string, name: string, text: string): number {
  const blob = `${slug} ${name}`.toLowerCase();
  let score = 0;
  if (/send|create|post|delete|update|write|publish|invite|revoke|upload/i.test(blob))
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
  discord: "DISCORD_LIST_CHANNELS",
  telegram: "TELEGRAM_GET_UPDATES",
  zoom: "ZOOM_LIST_MEETINGS",
  microsoftteams: "MICROSOFTTEAMS_LIST_CHANNELS",
  salesforce: "SALESFORCE_LIST_CONTACTS",
  pipedrive: "PIPEDRIVE_LIST_DEALS",
  twitter: "TWITTER_LIST_TWEETS",
  linkedin: "LINKEDIN_GET_MY_INFO",
  youtube: "YOUTUBE_LIST_CHANNEL_VIDEOS",
  instagram: "INSTAGRAM_GET_USER_MEDIA",
  facebook: "FACEBOOK_LIST_PAGES",
  zendesk: "ZENDESK_LIST_TICKETS",
  intercom: "INTERCOM_LIST_CONTACTS",
  stripe: "STRIPE_LIST_CUSTOMERS",
  dropbox: "DROPBOX_LIST_FOLDER",
  figma: "FIGMA_GET_TEAM_PROJECTS",
  vercel: "VERCEL_LIST_PROJECTS",
  supabase: "SUPABASE_LIST_PROJECTS",
  calendly: "CALENDLY_LIST_EVENTS",
  mailchimp: "MAILCHIMP_LIST_CAMPAIGNS",
  sendgrid: "SENDGRID_LIST_CONTACTS",
};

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
    const body = await req.json().catch(() => ({}));
    const userId = composioUserId(auth.userId);
    const toolkit = String(body.toolkit || "").toLowerCase().trim();
    const integration = getLaunchIntegration(toolkit);
    const message = String(body.message || body.text || "list").trim();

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
    const match =
      active.find((a) => {
        const integ = getLaunchIntegration(String(a.toolkit || ""));
        return integ?.slug === integration.slug;
      }) ||
      active.find((a) => {
        const raw = String(a.toolkit || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const want = integration.slug.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (raw === want) return true;
        return (integration.aliases || []).some(
          (al) => al.toLowerCase().replace(/[^a-z0-9]/g, "") === raw
        );
      });
    if (!match) {
      return NextResponse.json(
        {
          ok: false,
          error: `${integration.name} is not connected yet. Use Connect in this chat, then try again.`,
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

    // Category-specific discovery (safe reads only)
    const tryCategoryRead = async (): Promise<boolean> => {
      if (isAiConnector(match.toolkit)) {
        if (getAiAction(message) !== "read") return false;
        const tools = await discoverToolsForToolkit(match.toolkit, message);
        const ranked = [...tools].sort(
          (a, b) =>
            scoreAiTool(match.toolkit, message, b) -
            scoreAiTool(match.toolkit, message, a)
        );
        const best = ranked[0];
        if (!best || scoreAiTool(match.toolkit, message, best) < 40) return false;
        const prepared = buildAiToolArgs(message, best);
        if (!prepared.schemaAvailable) return false;
        toolSlug = best.slug;
        args = prepared.args;
        return true;
      }
      if (isCrmConnector(match.toolkit)) {
        if (getCrmAction(message) !== "read") return false;
        const tools = await discoverToolsForToolkit(match.toolkit, message);
        const ranked = [...tools].sort(
          (a, b) =>
            scoreCrmTool(match.toolkit, message, b) -
            scoreCrmTool(match.toolkit, message, a)
        );
        const best = ranked[0];
        if (best && scoreCrmTool(match.toolkit, message, best) >= 40) {
          const prepared = buildCrmReadArgs(message, best, match.toolkit);
          toolSlug = best.slug;
          args = prepared.args || {};
          return true;
        }
        return false;
      }
      if (isProductivityConnector(match.toolkit)) {
        if (getProductivityAction(message) !== "read") return false;
        const tools = await discoverToolsForToolkit(match.toolkit, message);
        const ranked = [...tools].sort(
          (a, b) =>
            scoreProductivityTool(match.toolkit, message, b) -
            scoreProductivityTool(match.toolkit, message, a)
        );
        const best = ranked[0];
        if (best && scoreProductivityTool(match.toolkit, message, best) >= 40) {
          const prepared = buildProductivityToolArgs(message, best, match.toolkit);
          toolSlug = best.slug;
          args = prepared.args || {};
          return true;
        }
      }
      if (isCommunicationConnector(match.toolkit)) {
        if (getCommunicationAction(message) !== "read") return false;
        const tools = await discoverToolsForToolkit(match.toolkit, message);
        const ranked = [...tools].sort(
          (a, b) =>
            scoreCommunicationTool(match.toolkit, message, b) -
            scoreCommunicationTool(match.toolkit, message, a)
        );
        const best = ranked[0];
        if (best && scoreCommunicationTool(match.toolkit, message, best) >= 40) {
          const prepared = buildCommunicationToolArgs(message, best, match.toolkit);
          toolSlug = best.slug;
          args = prepared.args || {};
          return true;
        }
      }
      if (isSocialConnector(match.toolkit)) {
        if (getSocialAction(message) !== "read") return false;
        const tools = await discoverToolsForToolkit(match.toolkit, message);
        const ranked = [...tools].sort(
          (a, b) =>
            scoreSocialTool(match.toolkit, message, b) -
            scoreSocialTool(match.toolkit, message, a)
        );
        const best = ranked[0];
        if (best && scoreSocialTool(match.toolkit, message, best) >= 40) {
          const prepared = buildSocialToolArgs(message, best, match.toolkit);
          toolSlug = best.slug;
          args = prepared.args || {};
          return true;
        }
      }
      if (isDeveloperConnector(match.toolkit)) {
        if (getDeveloperAction(message) !== "read") return false;
        const tools = await discoverToolsForToolkit(match.toolkit, message);
        const ranked = [...tools].sort(
          (a, b) =>
            scoreDeveloperTool(match.toolkit, message, b) -
            scoreDeveloperTool(match.toolkit, message, a)
        );
        const best = ranked[0];
        if (best && scoreDeveloperTool(match.toolkit, message, best) >= 40) {
          const prepared = buildDeveloperToolArgs(message, best);
          toolSlug = best.slug;
          args = prepared.args || {};
          return true;
        }
      }
      if (isMarketingConnector(match.toolkit)) {
        if (getMarketingAction(message) !== "read") return false;
        const tools = await discoverToolsForToolkit(match.toolkit, message);
        const ranked = [...tools].sort(
          (a, b) =>
            scoreMarketingTool(match.toolkit, message, b) -
            scoreMarketingTool(match.toolkit, message, a)
        );
        const best = ranked[0];
        if (best && scoreMarketingTool(match.toolkit, message, best) >= 40) {
          const prepared = buildMarketingToolArgs(message, best, match.toolkit);
          toolSlug = best.slug;
          args = prepared.args || {};
          return true;
        }
      }
      if (isCustomerSupportConnector(match.toolkit)) {
        if (getCustomerSupportAction(message) !== "read") return false;
        const tools = await discoverToolsForToolkit(match.toolkit, message);
        const ranked = [...tools].sort(
          (a, b) =>
            scoreCustomerSupportTool(match.toolkit, message, b) -
            scoreCustomerSupportTool(match.toolkit, message, a)
        );
        const best = ranked[0];
        if (best && scoreCustomerSupportTool(match.toolkit, message, best) >= 40) {
          const prepared = buildCustomerSupportToolArgs(message, best);
          toolSlug = best.slug;
          args = prepared.args || {};
          return true;
        }
      }
      if (isEcommerceConnector(match.toolkit)) {
        if (getEcommerceAction(message) !== "read") return false;
        const tools = await discoverToolsForToolkit(match.toolkit, message);
        const ranked = [...tools].sort(
          (a, b) =>
            scoreEcommerceTool(match.toolkit, message, b) -
            scoreEcommerceTool(match.toolkit, message, a)
        );
        const best = ranked[0];
        if (best && scoreEcommerceTool(match.toolkit, message, best) >= 40) {
          const prepared = buildEcommerceToolArgs(message, best, match.toolkit);
          toolSlug = best.slug;
          args = prepared.args || {};
          return true;
        }
      }
      if (isDataFormsConnector(match.toolkit)) {
        if (getDataFormsAction(message, match.toolkit) !== "read") return false;
        const tools = await discoverToolsForToolkit(match.toolkit, message);
        const ranked = [...tools].sort(
          (a, b) =>
            scoreDataFormsTool(match.toolkit, message, b) -
            scoreDataFormsTool(match.toolkit, message, a)
        );
        const best = ranked[0];
        if (best && scoreDataFormsTool(match.toolkit, message, best) >= 40) {
          const prepared = buildDataFormsToolArgs(message, best, match.toolkit);
          toolSlug = best.slug;
          args = prepared.args || {};
          return true;
        }
      }
      return Boolean(toolSlug);
    };

    await tryCategoryRead();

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
          (x) => !/send|create|post|delete|update|write|publish/i.test(x.slug)
        );
        if (safe) toolSlug = safe.slug;
      }
    }

    if (!toolSlug) {
      const fallback = getReadFallback(match.toolkit);
      if (
        fallback &&
        !/send|create|post|delete|update|write|publish|invite/i.test(fallback.slug)
      ) {
        toolSlug = fallback.slug;
      }
    }

    if (!toolSlug) {
      return NextResponse.json({
        ok: false,
        error: `${integration.name} is connected, but no safe read was found. Try “list latest” or reconnect the app.`,
      });
    }

    if (/SEND|CREATE|POST|DELETE|UPDATE|WRITE|PUBLISH|INVITE/i.test(toolSlug)) {
      return NextResponse.json(
        {
          ok: false,
          needsConfirmation: true,
          error:
            "That changes data. Ask me to plan it first, then approve before it runs.",
        },
        { status: 403 }
      );
    }

    if (toolSlug === "GMAIL_FETCH_EMAILS") args.max_results = 10;
    if (toolSlug === "NOTION_SEARCH" && args.query === undefined) args.query = "";
    if (/^INSTAGRAM_GET_IG_USER_MEDIA$|^INSTAGRAM_GET_USER_MEDIA$/i.test(toolSlug)) {
      args.ig_user_id = args.ig_user_id || "me";
      args.fields =
        args.fields ||
        "id,media_type,media_url,permalink,caption,timestamp,like_count,comments_count";
      args.limit = args.limit || 10;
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
      text: message,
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
      return NextResponse.json({
        ok: false,
        status: "failed",
        error:
          safeFailureSummary ||
          result.error ||
          "Could not read from this app. Try reconnecting in this chat.",
        summary:
          safeFailureSummary ||
          result.error ||
          "Could not read from this app. Try reconnecting in this chat.",
        toolkit: match.toolkit,
      });
    }

    const safeData = isDeveloperConnector(match.toolkit)
      ? redactDeveloperOutput(result.data)
      : result.data;
    const formatted = formatToolResult(safeData);
    const safeSummary = isDeveloperConnector(match.toolkit)
      ? String(redactDeveloperOutput(verified.summary) || "")
      : verified.summary;

    return NextResponse.json({
      ok: true,
      status: verified.status,
      summary: formatted || safeSummary,
      formatted: formatted || safeSummary,
      toolkit: match.toolkit,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not read that app." },
      { status: 500 }
    );
  }
}
