import { NextRequest, NextResponse } from "next/server";
import { buildNexaSystemPrompt, scrubPublicText } from "@/lib/nexaBrain";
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
import { callGemini, callOpenAICompat, callOllama } from "@/lib/modelClients";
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
        ? body.systemHint.trim().slice(0, 1500)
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
        const connectorConnected = active.some(
          (a) => getLaunchIntegration(String(a.toolkit || ""))?.slug === connector.slug
        );
        if (!connectorConnected) {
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
          { ok: false, error: "This app chat is temporarily unavailable. Please try again." },
          { status: 503 }
        );
      }
    }

    let system = buildNexaSystemPrompt({
      userName: typeof body.userName === "string" ? body.userName : undefined,
      connectedLabels,
    });

    if (systemHint) {
      system +=
        "\n\n---\nEmployee mode:\n" +
        systemHint +
        "\nProduce concrete, structured, useful output for the user request. " +
        "Do not claim external apps were updated unless a tool ran.";
    }

    if (connector) {
      system +=
        "\n\n---\nConnector isolation (hard rule):\n" +
        "This thread is exclusively for " +
        connector.name +
        " (" +
        connector.slug +
        "). " +
        "Refuse requests about other apps. Do not use tools or data from any other connection. " +
        "If the user asks about another product, tell them to open that product's own chat.";
      if (isCrmConnector(connector.slug)) system += "\n\n" + crmConnectorPrompt(connector.slug);
      if (isAiConnector(connector.slug)) system += "\n\n" + aiConnectorPrompt(connector.slug);
      if (isSocialConnector(connector.slug))
        system += "\n\n" + socialConnectorPrompt(connector.slug);
      if (isDeveloperConnector(connector.slug))
        system += "\n\n" + developerConnectorPrompt(connector.slug);
      if (isProductivityConnector(connector.slug))
        system += "\n\n" + productivityConnectorPrompt(connector.slug);
      if (isCommunicationConnector(connector.slug))
        system += "\n\n" + communicationConnectorPrompt(connector.slug);
      if (isMarketingConnector(connector.slug))
        system += "\n\n" + marketingConnectorPrompt(connector.slug);
      if (isCustomerSupportConnector(connector.slug))
        system += "\n\n" + customerSupportConnectorPrompt(connector.slug);
      if (isEcommerceConnector(connector.slug))
        system += "\n\n" + ecommerceConnectorPrompt(connector.slug);
      if (isDataFormsConnector(connector.slug))
        system += "\n\n" + dataFormsConnectorPrompt(connector.slug);
    }

    const history = Array.isArray(body.history) ? body.history : [];
    const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
      { role: "system", content: system },
    ];
    for (const h of history.slice(-12)) {
      if (!h || typeof h !== "object") continue;
      const role = h.role === "assistant" ? "assistant" : "user";
      const content = String(h.content || "").slice(0, 4000);
      if (content) messages.push({ role, content });
    }
    messages.push({ role: "user", content: message.slice(0, 4000) });

    const geminiMessages = messages.filter((m) => m.role !== "system");

    async function recordUsage() {
      try {
        await incrementChatMessages(userId, 1, null, snap.limits.chatWindowHours || 6);
      } catch (e) {
        console.error("[nexa/chat] incrementChatMessages", e);
      }
    }

    const geminiKey = getApiKey("GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY");
    if (geminiKey) {
      try {
        const out = await callGemini({
          apiKey: geminiKey,
          model: process.env.GEMINI_MODEL || "gemini-2.0-flash",
          system,
          messages: geminiMessages,
        });
        if (out?.ok !== false && out?.text) {
          await recordUsage();
          return NextResponse.json({
            ok: true,
            message: scrubPublicText(String(out.text || "")),
          });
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
          await recordUsage();
          return NextResponse.json({
            ok: true,
            message: scrubPublicText(String(out.text || "")),
          });
        }
      } catch (e) {
        console.error("[nexa/chat] openai", e);
      }
    }

    try {
      const out = await callOllama({
        model: process.env.OLLAMA_MODEL || "llama3.2",
        messages,
      });
      if (out?.ok !== false && out?.text) {
        await recordUsage();
        return NextResponse.json({
          ok: true,
          message: scrubPublicText(String(out.text || "")),
        });
      }
    } catch {
      /* fall through */
    }

    await recordUsage();
    return NextResponse.json({
      ok: true,
      message:
        connector
          ? `I'm ready to help with ${connector.name}. Try a specific request like listing items or drafting a message.`
          : "I'm ready. Open an app chat from the sidebar and ask for real work on that connection.",
    });
  } catch (e) {
    console.error("[nexa/chat]", e);
    return NextResponse.json(
      { ok: false, error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
