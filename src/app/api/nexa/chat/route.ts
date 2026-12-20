import { NextRequest, NextResponse } from "next/server";
import { buildNexaSystemPrompt, scrubPublicText } from "@/lib/nexaBrain";
import { callOpenAICompat, callGemini, callOllama } from "@/lib/agentBuilder/modelClients";
import { requireAuthUser } from "@/lib/apiAuth";
import {
  ensureFreeSubscription,
  getBillingSnapshot,
  incrementChatMessages,
} from "@/lib/billing";
import { LIMIT_MESSAGES } from "@/lib/plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function getApiKey(...names: string[]): string | null {
  for (const name of names) {
    const raw = process.env[name];
    if (raw && raw.trim()) return raw.trim();
  }
  return null;
}

/** Deterministic useful output when LLM providers are down — never pretend apps were updated. */
function deliverableFallback(message: string, agentName?: string): string | null {
  const who = agentName || "this employee";

  if (/\b(content calendar|calendar|captions?|hashtags?)\b/i.test(message)) {
    return (
      `${who} — draft content calendar (edit before publishing):\n\n` +
      `Day 1 — Launch teaser\nCaption: We're building something teams will actually use. Soft launch this week.\nHashtags: #SaaS #ProductLaunch #Startup\n\n` +
      `Day 2 — Problem framing\nCaption: Context-switching kills focus. Here's the workflow pain we're solving.\nHashtags: #Productivity #WorkOS #Founders\n\n` +
      `Day 3 — Feature highlight\nCaption: One place for AI employees, connections, and the Work Board.\nHashtags: #AIagents #Automation #B2B\n\n` +
      `Day 4 — Social proof / use case\nCaption: Hire a role once. Reuse it for weekly content, research, and ops.\nHashtags: #AIEmployees #NoCode #Growth\n\n` +
      `Day 5 — CTA\nCaption: Start free — hire your first AI employee in minutes.\nHashtags: #GetStarted #SaaSTools #BuildInPublic\n\n` +
      `Note: This is a draft only. Nothing was posted to connected apps.`
    );
  }

  if (/\b(draft|write|outline|prepare|suggest|ideas?|report|script|email)\b/i.test(message)) {
    return (
      `${who} — structured draft:\n\n` +
      `1. Goal: ${message.slice(0, 160)}\n` +
      `2. Audience: your customers / team\n` +
      `3. Outline:\n` +
      `   • Opening hook\n` +
      `   • 3 key points with concrete examples\n` +
      `   • Clear next step / CTA\n` +
      `4. Suggested tone: clear, specific, no hype\n\n` +
      `Reply with constraints (length, channel, brand voice) and I'll refine. Nothing was sent externally.`
    );
  }

  if (/\b(research|summarize|analyze|competitive)\b/i.test(message)) {
    return (
      `${who} — research plan:\n\n` +
      `• Scope: ${message.slice(0, 160)}\n` +
      `• Sources to check: product site, pricing, changelog, G2/Capterra, recent posts\n` +
      `• Deliverable: 5 bullet findings + risks + opportunities\n` +
      `• Connect Notion/Drive if you want this saved to a workspace\n\n` +
      `No external tools were run for this reply.`
    );
  }

  return null;
}

/**
 * POST /api/nexa/chat
 * Grounded conversational help for Nexa product questions.
 * Does NOT execute tools — caller handles app operations.
 * Optional body.systemHint steers employee deliverable replies.
 * Enforces plan maxChatMessagesPerMonth (counts 1 per request).
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const message = String(body.message || "").trim();
    if (!message) {
      return NextResponse.json(
        { ok: false, error: "Empty message" },
        { status: 400 }
      );
    }

    const wantDebug = Boolean(body.debug);

    // Plan quota — free = 5_000 chat msgs/month, pro = 200_000
    await ensureFreeSubscription(auth.userId);
    const snap = await getBillingSnapshot(auth.userId);
    if (snap.chatMessagesThisPeriod >= snap.limits.maxChatMessagesPerMonth) {
      return NextResponse.json(
        {
          ok: false,
          limitReached: true,
          error: LIMIT_MESSAGES.chat,
          message: LIMIT_MESSAGES.chat,
          chatMessagesThisPeriod: snap.chatMessagesThisPeriod,
          maxChatMessagesPerMonth: snap.limits.maxChatMessagesPerMonth,
        },
        { status: 403 }
      );
    }

    const systemHint =
      typeof body.systemHint === "string" && body.systemHint.trim()
        ? body.systemHint.trim().slice(0, 1500)
        : "";

    let system = buildNexaSystemPrompt({
      userName: body.userName ? String(body.userName) : undefined,
      agentNames: Array.isArray(body.agentNames) ? body.agentNames.map(String) : [],
      connectedLabels: Array.isArray(body.connectedLabels)
        ? body.connectedLabels.map(String)
        : [],
      connectionUsed: Number(body.connectionUsed) || 0,
      connectionLimit: Number(body.connectionLimit) || 5,
      recentRunCount: Number(body.recentRunCount) || 0,
      failedRunCount: Number(body.failedRunCount) || 0,
    });

    if (systemHint) {
      system +=
        "\n\n---\nEmployee mode:\n" +
        systemHint +
        "\nProduce concrete, structured, useful output for the user request. " +
        "Do not claim external apps were updated unless a tool ran. " +
        "Prefer calendars, drafts, outlines, and lists over generic product help.";
    }

    const history = Array.isArray(body.history)
      ? body.history
          .filter(
            (m: { role?: string; content?: string }) =>
              m &&
              (m.role === "user" || m.role === "assistant") &&
              typeof m.content === "string"
          )
          .slice(-6)
          .map((m: { role: string; content: string }) => ({
            role: m.role as "user" | "assistant",
            content: String(m.content).slice(0, 2000),
          }))
      : [];

    const messages = [
      { role: "system" as const, content: system },
      ...history,
      { role: "user" as const, content: message.slice(0, 2000) },
    ];

    const geminiKey = getApiKey(
      "GEMINI_API_KEY",
      "GOOGLE_API_KEY",
      "GOOGLE_GENERATIVE_AI_API_KEY"
    );
    // Groq's current production model catalog is metered. Only enable it when
    // an operator explicitly selects a model; never spend on a silent fallback.
    const groqModel = getApiKey("GROQ_MODEL");
    const groqKey = groqModel ? getApiKey("GROQ_API_KEY") : null;
    // Only hit paid/secondary providers when explicitly enabled — avoids 504
    // from chaining empty OpenAI/DeepSeek/Ollama calls after Gemini fails.
    const tryAll = process.env.NEXA_TRY_ALL_PROVIDERS === "1";
    const openaiKey = tryAll ? getApiKey("OPENAI_API_KEY") : null;
    const deepseekKey = tryAll ? getApiKey("DEEPSEEK_API_KEY") : null;
    const openrouterModel = getApiKey("OPENROUTER_MODEL");
    const openrouterKey =
      tryAll && openrouterModel ? getApiKey("OPENROUTER_API_KEY") : null;
    const ollamaKey = tryAll ? getApiKey("OLLAMA_API_KEY") : null;

    type NamedAttempt = {
      name: string;
      model: string;
      run: () => Promise<{ ok: true; text: string } | { ok: false; error: string }>;
    };
    const attempts: NamedAttempt[] = [];

    // Gemini first — at most 2 model ids (GEMINI_MODEL overrides)
    if (geminiKey) {
      const configuredModel = getApiKey("GEMINI_MODEL");
      const preferred = configuredModel &&
        ["gemini-3.8-flash", "gemini-3.5-flash-lite"].includes(configuredModel)
        ? configuredModel
        : null;
      const geminiModels = preferred
        ? [preferred, "gemini-3.8-flash"].filter(
            (v, i, a) => a.indexOf(v) === i
          )
        : ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
      for (const model of geminiModels.slice(0, 2)) {
        attempts.push({
          name: "gemini",
          model,
          run: () =>
            callGemini({
              apiKey: geminiKey,
              model,
              system,
              messages: [...history, { role: "user", content: message }],
              jsonMode: false,
            }),
        });
      }
    }
    if (groqKey && groqModel) {
      const model = groqModel;
      attempts.push({
        name: "groq",
        model,
        run: () =>
          callOpenAICompat({
            baseUrl: "https://api.groq.com/openai/v1",
            model,
            apiKey: groqKey,
            messages,
            jsonMode: false,
          }),
      });
    }
    if (openaiKey) {
      const model = getApiKey("OPENAI_MODEL") || "gpt-4o-mini";
      attempts.push({
        name: "openai",
        model,
        run: () =>
          callOpenAICompat({
            baseUrl: "https://api.openai.com/v1",
            model,
            apiKey: openaiKey,
            messages,
            jsonMode: false,
          }),
      });
    }
    if (deepseekKey) {
      const model = getApiKey("DEEPSEEK_MODEL") || "deepseek-chat";
      attempts.push({
        name: "deepseek",
        model,
        run: () =>
          callOpenAICompat({
            baseUrl: "https://api.deepseek.com",
            model,
            apiKey: deepseekKey,
            messages,
            jsonMode: false,
          }),
      });
    }
    if (openrouterKey && openrouterModel) {
      const model = openrouterModel;
      attempts.push({
        name: "openrouter",
        model,
        run: () =>
          callOpenAICompat({
            baseUrl: "https://openrouter.ai/api/v1",
            model,
            apiKey: openrouterKey,
            messages,
            jsonMode: false,
            extraHeaders: {
              "HTTP-Referer":
                process.env.NEXT_PUBLIC_APP_URL ||
                "https://www.nexaiintelligence.online",
              "X-Title": "Nexa",
            },
          }),
      });
    }
    if (ollamaKey) {
      const base = (
        process.env.OLLAMA_API_BASE ||
        process.env.OLLAMA_HOST ||
        "https://ollama.com/api"
      ).replace(/\/$/, "");
      const model = (process.env.OLLAMA_MODEL || "gpt-oss:20b").split(",")[0].trim();
      attempts.push({
        name: "ollama",
        model,
        run: () =>
          callOllama({
            baseUrl: base,
            model,
            apiKey: ollamaKey,
            messages,
            jsonFormat: false,
          }),
      });
    }

    const attemptLog: { name: string; model: string; ok: boolean; detail?: string }[] =
      [];

    const recordUsage = async () => {
      try {
        await incrementChatMessages(auth.userId, 1, snap.periodStart);
      } catch (e) {
        console.error("[nexa/chat] incrementChatMessages", e);
      }
    };

    for (const attempt of attempts) {
      try {
        const result = await attempt.run();
        if (result.ok && result.text.trim().length > 8) {
          attemptLog.push({ name: attempt.name, model: attempt.model, ok: true });
          await recordUsage();
          return NextResponse.json({
            ok: true,
            message: scrubPublicText(result.text).slice(0, 3500),
            provider: attempt.name,
            model: attempt.model,
            ...(wantDebug ? { attempts: attemptLog } : {}),
          });
        }
        attemptLog.push({
          name: attempt.name,
          model: attempt.model,
          ok: false,
          detail: result.ok ? "empty_or_short" : result.error,
        });
      } catch (e) {
        attemptLog.push({
          name: attempt.name,
          model: attempt.model,
          ok: false,
          detail: e instanceof Error ? e.message.slice(0, 120) : "throw",
        });
      }
    }

    console.error(
      "[nexa/chat] all providers failed",
      attemptLog.map((a) => `${a.name}:${a.model}:${a.detail || "fail"}`).join(" | ")
    );

    const agents: string[] = Array.isArray(body.agentNames)
      ? body.agentNames.map(String)
      : [];
    const agentName = agents[0];

    if (systemHint) {
      const crafted = deliverableFallback(message, agentName);
      if (crafted) {
        await recordUsage();
        return NextResponse.json({
          ok: true,
          message: crafted,
          fallback: true,
          ...(wantDebug ? { attempts: attemptLog } : {}),
        });
      }
    }

    const labels: string[] = Array.isArray(body.connectedLabels)
      ? body.connectedLabels.map(String)
      : [];
    let fallback =
      "I help with your AI team, connected apps, hiring, and Work Board. ";
    if (labels[0]) fallback += `Try “check ${labels[0]}”. `;
    if (agents[0]) fallback += `Or open “${agents[0]}”. `;
    fallback += "Say list my team, what’s connected, or hire an employee.";

    await recordUsage();
    return NextResponse.json({
      ok: true,
      message: fallback,
      fallback: true,
      ...(wantDebug ? { attempts: attemptLog } : {}),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Chat unavailable" },
      { status: 500 }
    );
  }
}
