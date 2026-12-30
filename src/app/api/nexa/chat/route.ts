import { NextRequest, NextResponse } from "next/server";
import { buildNexaSystemPrompt, scrubPublicText } from "@/lib/nexaBrain";
import {
  distillBrainDelta,
  loadUserBrainNotes,
  saveUserBrainNotes,
} from "@/lib/nexaUserBrain";
import { requireAuthUser } from "@/lib/apiAuth";
import {
  ensureFreeSubscription,
  getBillingSnapshot,
  incrementChatMessages,
} from "@/lib/billing";
import { LIMIT_MESSAGES } from "@/lib/plans";
import { getLaunchIntegration } from "@/lib/composio/launchIntegrations";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import { composioUserId } from "@/lib/composio/client";
import { callGemini, callOpenAICompat } from "@/lib/modelClients";
import { getApiKey } from "@/lib/env";
import { crmConnectorPrompt, isCrmConnector } from "@/lib/nexa/crmConnectors";
import { aiConnectorPrompt, isAiConnector } from "@/lib/nexa/aiConnectors";
import { isSocialConnector, socialConnectorPrompt } from "@/lib/nexa/socialConnectors";
import { developerConnectorPrompt, isDeveloperConnector } from "@/lib/nexa/developerConnectors";
import { isProductivityConnector, productivityConnectorPrompt } from "@/lib/nexa/productivityConnectors";
import { communicationConnectorPrompt, isCommunicationConnector } from "@/lib/nexa/communicationConnectors";
import { isMarketingConnector, marketingConnectorPrompt } from "@/lib/nexa/marketingConnectors";
import { customerSupportConnectorPrompt, isCustomerSupportConnector } from "@/lib/nexa/customerSupportConnectors";
import { ecommerceConnectorPrompt, isEcommerceConnector } from "@/lib/nexa/ecommerceConnectors";
import { dataFormsConnectorPrompt, isDataFormsConnector } from "@/lib/nexa/dataFormsConnectors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function connectorWorkRules(name: string): string {
  return [
    `This chat is only for ${name}.`,
    "Do the exact work the user asked for.",
    "Plain text only. No asterisk bold. No AI filler.",
    "Never mention connections plumbing, keys, or internal systems.",
    "If you need a missing detail, ask one short question.",
  ].join(" ");
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const userId = auth.userId;

  try {
    const body = await req.json().catch(() => ({}));
    const message = String(body.message || "").trim();
    if (!message) {
      return NextResponse.json({ ok: false, error: "Empty message" }, { status: 400 });
    }

    await ensureFreeSubscription(userId);
    const snap = await getBillingSnapshot(userId);
    const chatCap =
      snap.limits.maxChatMessagesPerWindow ?? snap.limits.maxChatMessagesPerMonth;
    if (snap.chatMessagesThisPeriod >= chatCap) {
      return NextResponse.json(
        {
          ok: false,
          limitReached: true,
          error: LIMIT_MESSAGES.chat,
          message: LIMIT_MESSAGES.chat,
          chatMessagesThisPeriod: snap.chatMessagesThisPeriod,
          maxChatMessagesPerWindow: chatCap,
          chatWindowHours: snap.limits.chatWindowHours,
          chatWindowEndsAt: snap.chatWindowEndsAt,
        },
        { status: 403 }
      );
    }

    const systemHint =
      typeof body.systemHint === "string" && body.systemHint.trim()
        ? body.systemHint.trim().slice(0, 1200)
        : "";

    const connectorSlugInput =
      typeof body.connectorSlug === "string" ? body.connectorSlug.trim() : "";
    const connector = connectorSlugInput
      ? getLaunchIntegration(connectorSlugInput)
      : undefined;
    if (connectorSlugInput && !connector) {
      return NextResponse.json(
        { ok: false, error: "This app chat is not available." },
        { status: 400 }
      );
    }

    let connectedLabels: string[] = [];
    try {
      const accounts = await listUserAccounts(composioUserId(userId));
      const active = accounts.filter((a) => isFullyConnected(a.status, a.isDisabled));
      if (connector) {
        const ok = active.some(
          (a) => getLaunchIntegration(String(a.toolkit || ""))?.slug === connector.slug
        );
        if (!ok) {
          return NextResponse.json(
            { ok: false, error: `Connect ${connector.name} before using this chat.` },
            { status: 403 }
          );
        }
        connectedLabels = [connector.name];
      } else {
        connectedLabels = active.map(
          (a) => getLaunchIntegration(String(a.toolkit || ""))?.name || String(a.toolkit || "")
        );
      }
    } catch {
      if (connector) {
        return NextResponse.json(
          { ok: false, error: "This app chat is temporarily unavailable. Try again." },
          { status: 503 }
        );
      }
    }

    const learnedNotes = await loadUserBrainNotes(userId);

    let system = buildNexaSystemPrompt({
      userName: typeof body.userName === "string" ? body.userName : undefined,
      connectedLabels,
      learnedNotes,
    });

    if (connector) {
      system += "\n\n" + connectorWorkRules(connector.name);
      if (systemHint) system += "\n" + systemHint.slice(0, 800);
      // Domain skill packs — keep short
      const packs: string[] = [];
      if (isCrmConnector(connector.slug)) packs.push(crmConnectorPrompt(connector.slug));
      if (isAiConnector(connector.slug)) packs.push(aiConnectorPrompt(connector.slug));
      if (isSocialConnector(connector.slug)) packs.push(socialConnectorPrompt(connector.slug));
      if (isDeveloperConnector(connector.slug))
        packs.push(developerConnectorPrompt(connector.slug));
      if (isProductivityConnector(connector.slug))
        packs.push(productivityConnectorPrompt(connector.slug));
      if (isCommunicationConnector(connector.slug))
        packs.push(communicationConnectorPrompt(connector.slug));
      if (isMarketingConnector(connector.slug))
        packs.push(marketingConnectorPrompt(connector.slug));
      if (isCustomerSupportConnector(connector.slug))
        packs.push(customerSupportConnectorPrompt(connector.slug));
      if (isEcommerceConnector(connector.slug))
        packs.push(ecommerceConnectorPrompt(connector.slug));
      if (isDataFormsConnector(connector.slug))
        packs.push(dataFormsConnectorPrompt(connector.slug));
      if (packs[0]) system += "\n\n" + packs[0].slice(0, 1200);
    } else if (systemHint) {
      system += "\n\n" + systemHint.slice(0, 800);
    }

    const history = Array.isArray(body.history) ? body.history : [];
    const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
      { role: "system", content: system },
    ];
    // Short history = faster + tighter context
    for (const h of history.slice(-6)) {
      if (!h || typeof h !== "object") continue;
      const role = h.role === "assistant" ? "assistant" : "user";
      const content = String(h.content || "").slice(0, 1500);
      if (content) messages.push({ role, content });
    }
    messages.push({ role: "user", content: message.slice(0, 3000) });

    const geminiMessages = messages.filter((m) => m.role !== "system");

    async function recordUsageAndBrain() {
      try {
        await incrementChatMessages(userId, 1, null, snap.limits.chatWindowHours || 6);
      } catch (e) {
        console.error("[nexa/chat] usage", e);
      }
      try {
        const next = distillBrainDelta(message, learnedNotes);
        if (next && next !== learnedNotes) await saveUserBrainNotes(userId, next);
      } catch {
        /* best-effort */
      }
    }

    const reply = async (raw: string) => {
      await recordUsageAndBrain();
      return NextResponse.json({
        ok: true,
        message: scrubPublicText(raw),
      });
    };

    // Gemini first — tuned for speed and plain work output
    const geminiKey = getApiKey("GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY");
    if (geminiKey) {
      try {
        const out = await callGemini({
          apiKey: geminiKey,
          model: process.env.GEMINI_MODEL || "gemini-2.0-flash",
          system,
          messages: geminiMessages,
          temperature: 0.35,
          maxOutputTokens: 900,
          timeoutMs: 14000,
        });
        if (out?.ok !== false && out?.text) {
          return await reply(String(out.text || ""));
        }
      } catch (e) {
        console.error("[nexa/chat] gemini", e);
      }
    }

    const openaiKey = getApiKey("OPENAI_API_KEY");
    if (openaiKey) {
      try {
        const out = await callOpenAICompat({
          apiKey: openaiKey,
          baseUrl: process.env.OPENAI_BASE_URL,
          model: process.env.OPENAI_MODEL || "gpt-4o-mini",
          messages,
        });
        if (out?.ok !== false && out?.text) {
          return await reply(String(out.text || ""));
        }
      } catch (e) {
        console.error("[nexa/chat] openai", e);
      }
    }

    await recordUsageAndBrain();
    return NextResponse.json({
      ok: true,
      message: connector
        ? `Tell me exactly what you need in ${connector.name} — for example list recent items or draft a short message.`
        : "Open an app chat from the sidebar and tell me the job to do.",
    });
  } catch (e) {
    console.error("[nexa/chat]", e);
    return NextResponse.json(
      { ok: false, error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
