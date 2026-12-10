import { NextRequest, NextResponse } from "next/server";
import { buildNexaSystemPrompt, scrubPublicText } from "@/lib/nexaBrain";
import { callOpenAICompat, callGemini, callOllama } from "@/lib/agentBuilder/modelClients";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

function getApiKey(...names: string[]): string | null {
  for (const name of names) {
    const raw = process.env[name];
    if (raw && raw.trim()) return raw.trim();
  }
  return null;
}

/**
 * POST /api/nexa/chat
 * Grounded conversational help for Nexa product questions.
 * Does NOT execute tools — caller handles app operations.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  try {
    if (Number(req.headers.get("content-length") || 0) > 64 * 1024) return NextResponse.json({ ok: false, error: "Message is too large." }, { status: 413 });
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) {
      return NextResponse.json(
        { ok: false, error: "Empty message" },
        { status: 400 }
      );
    }

    if (message.length > 4000) return NextResponse.json({ ok: false, error: "Message is too long." }, { status: 413 });
    if ((body.history != null && (!Array.isArray(body.history) || body.history.length > 20)) ||
      (body.agentNames != null && (!Array.isArray(body.agentNames) || body.agentNames.length > 30)) ||
      (body.connectedLabels != null && (!Array.isArray(body.connectedLabels) || body.connectedLabels.length > 30))) {
      return NextResponse.json({ ok: false, error: "Conversation context is too large." }, { status: 400 });
    }
    const system = buildNexaSystemPrompt({
      userName: typeof body.userName === "string" ? body.userName.slice(0, 120) : undefined,
      agentNames: Array.isArray(body.agentNames) ? body.agentNames.map(String) : [],
      connectedLabels: Array.isArray(body.connectedLabels)
        ? body.connectedLabels.map(String)
        : [],
      connectionUsed: Number(body.connectionUsed) || 0,
      connectionLimit: Number(body.connectionLimit) || 5,
      recentRunCount: Number(body.recentRunCount) || 0,
      failedRunCount: Number(body.failedRunCount) || 0,
    });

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
    const groqKey = getApiKey("GROQ_API_KEY");
    const openaiKey = getApiKey("OPENAI_API_KEY");
    const deepseekKey = getApiKey("DEEPSEEK_API_KEY");
    const openrouterKey = getApiKey("OPENROUTER_API_KEY");
    const ollamaKey = getApiKey("OLLAMA_API_KEY");

    type Attempt = () => Promise<string | null>;
    const attempts: Attempt[] = [];

    if (groqKey) {
      attempts.push(async () =>
        callOpenAICompat({
          baseUrl: "https://api.groq.com/openai/v1",
          model: getApiKey("GROQ_MODEL") || "llama-3.3-70b-versatile",
          apiKey: groqKey,
          messages,
          jsonMode: false,
        })
      );
    }
    if (geminiKey) {
      attempts.push(async () =>
        callGemini({
          apiKey: geminiKey,
          model: getApiKey("GEMINI_MODEL") || "gemini-3.8-flash",
          system,
          messages: [...history, { role: "user", content: message }],
        })
      );
    }
    if (openaiKey) {
      attempts.push(async () =>
        callOpenAICompat({
          baseUrl: "https://api.openai.com/v1",
          model: getApiKey("OPENAI_MODEL") || "gpt-4o-mini",
          apiKey: openaiKey,
          messages,
          jsonMode: false,
        })
      );
    }
    if (deepseekKey) {
      attempts.push(async () =>
        callOpenAICompat({
          baseUrl: "https://api.deepseek.com",
          model: getApiKey("DEEPSEEK_MODEL") || "deepseek-chat",
          apiKey: deepseekKey,
          messages,
          jsonMode: false,
        })
      );
    }
    if (openrouterKey) {
      attempts.push(async () =>
        callOpenAICompat({
          baseUrl: "https://openrouter.ai/api/v1",
          model: getApiKey("OPENROUTER_MODEL") || "google/gemini-3.8-flash",
          apiKey: openrouterKey,
          messages,
          jsonMode: false,
          extraHeaders: {
            "HTTP-Referer":
              process.env.NEXT_PUBLIC_APP_URL ||
              "https://www.nexaiintelligence.online",
            "X-Title": "Nexa",
          },
        })
      );
    }
    if (ollamaKey) {
      const base = (
        process.env.OLLAMA_API_BASE ||
        process.env.OLLAMA_HOST ||
        "https://ollama.com/api"
      ).replace(/\/$/, "");
      attempts.push(async () =>
        callOllama({
          baseUrl: base,
          model: (process.env.OLLAMA_MODEL || "gpt-oss:20b").split(",")[0].trim(),
          apiKey: ollamaKey,
          messages,
          jsonFormat: false,
        })
      );
    }

    for (const attempt of attempts) {
      try {
        const text = await attempt();
        if (text && text.trim().length > 8) {
          return NextResponse.json({
            ok: true,
            message: scrubPublicText(text).slice(0, 2500),
          });
        }
      } catch {
        /* next */
      }
    }

    // Deterministic grounded fallback when no model answers
    const labels: string[] = Array.isArray(body.connectedLabels)
      ? body.connectedLabels.map(String)
      : [];
    const agents: string[] = Array.isArray(body.agentNames)
      ? body.agentNames.map(String)
      : [];
    let fallback =
      "I help with your AI team, connected apps, hiring, and Work Board. ";
    if (labels[0]) fallback += `Try “check ${labels[0]}”. `;
    if (agents[0]) fallback += `Or open “${agents[0]}”. `;
    fallback += "Say list my team, what’s connected, or hire an employee.";

    return NextResponse.json({ ok: true, message: fallback, fallback: true });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Chat unavailable" },
      { status: 500 }
    );
  }
}
