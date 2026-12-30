/**
 * Shared LLM HTTP clients for the AI Employee Builder and Nexa chat.
 */

export type ModelOk = { ok: true; text: string };
export type ModelFail = { ok: false; error: string };
export type ModelResult = ModelOk | ModelFail;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  ms = 20000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function shortErr(status: number, body: string): string {
  const snippet = body.replace(/\s+/g, " ").trim().slice(0, 160);
  return snippet ? `HTTP ${status}: ${snippet}` : `HTTP ${status}`;
}

export async function callOpenAICompat(params: {
  baseUrl: string;
  model: string;
  apiKey: string;
  messages: { role: string; content: string }[];
  extraHeaders?: Record<string, string>;
  jsonMode?: boolean;
  timeoutMs?: number;
}): Promise<ModelResult> {
  try {
    const body: Record<string, unknown> = {
      model: params.model,
      temperature: 0.2,
      messages: params.messages,
    };
    if (params.jsonMode) {
      body.response_format = { type: "json_object" };
    }
    const res = await fetchWithTimeout(
      `${params.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.apiKey}`,
          ...(params.extraHeaders || {}),
        },
        body: JSON.stringify(body),
      },
      Math.max(3000, Math.min(28000, params.timeoutMs || 28000))
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(
        "[modelClients] openai-compat HTTP",
        res.status,
        params.model,
        errText.slice(0, 240)
      );
      if (params.jsonMode && (res.status === 400 || res.status === 404)) {
        return callOpenAICompat({ ...params, jsonMode: false });
      }
      return { ok: false, error: shortErr(res.status, errText) };
    }
    const data = (await res.json().catch(() => ({}))) as {
      choices?: { message?: { content?: string } }[];
      error?: { message?: string };
    };
    if (data.error?.message) {
      return { ok: false, error: String(data.error.message).slice(0, 160) };
    }
    const text = data.choices?.[0]?.message?.content?.trim() || "";
    if (!text) return { ok: false, error: "empty_content" };
    return { ok: true, text };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "network_error";
    return { ok: false, error: msg.slice(0, 120) };
  }
}

export async function callGemini(params: {
  apiKey: string;
  model: string;
  system: string;
  messages: { role: string; content: string }[];
  images?: { mimeType: string; data: string }[];
  /** When true, ask Gemini for JSON. Default false for free-form chat. */
  jsonMode?: boolean;
  timeoutMs?: number;
}): Promise<ModelResult> {
  try {
    const contents: {
      role: string;
      parts: ({ text: string } | { inlineData: { mimeType: string; data: string } })[];
    }[] = params.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));
    if (params.images?.length) {
      const lastUser = [...contents].reverse().find((item) => item.role === "user");
      if (lastUser) {
        lastUser.parts.push(
          ...params.images.slice(0, 1).map((image) => ({
            inlineData: { mimeType: image.mimeType, data: image.data },
          }))
        );
      }
    }
    // Gemini requires at least one user turn
    if (contents.length === 0) {
      contents.push({ role: "user", parts: [{ text: "Hello" }] });
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${params.model}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

    const generationConfig: Record<string, unknown> = {
      temperature: 0.2,
    };
    if (params.jsonMode) {
      generationConfig.responseMimeType = "application/json";
    }

    const res = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.system }] },
          contents,
          generationConfig,
        }),
      },
      Math.max(3000, Math.min(28000, params.timeoutMs || 28000))
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(
        "[modelClients] gemini HTTP",
        res.status,
        params.model,
        errText.slice(0, 240)
      );
      if (params.jsonMode && (res.status === 400 || res.status === 404)) {
        return callGemini({ ...params, jsonMode: false });
      }
      return { ok: false, error: shortErr(res.status, errText) };
    }
    const data = (await res.json().catch(() => ({}))) as {
      candidates?: {
        content?: { parts?: { text?: string }[] };
        finishReason?: string;
      }[];
      error?: { message?: string };
      promptFeedback?: { blockReason?: string };
    };
    if (data.error?.message) {
      return { ok: false, error: String(data.error.message).slice(0, 160) };
    }
    if (data.promptFeedback?.blockReason) {
      return {
        ok: false,
        error: `blocked:${data.promptFeedback.blockReason}`,
      };
    }
    const parts = data.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => p.text || "").join("").trim();
    if (!text) {
      const reason = data.candidates?.[0]?.finishReason || "empty_content";
      return { ok: false, error: reason };
    }
    return { ok: true, text };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "network_error";
    return { ok: false, error: msg.slice(0, 120) };
  }
}

/**
 * Ollama Cloud (https://ollama.com/api) or self-hosted Ollama.
 * Auth: Authorization Bearer. Never log apiKey.
 */
export async function callOllama(params: {
  baseUrl: string;
  model: string;
  apiKey: string;
  messages: { role: string; content: string }[];
  jsonFormat?: boolean;
  timeoutMs?: number;
}): Promise<ModelResult> {
  try {
    const base = params.baseUrl.replace(/\/$/, "");
    const chatUrl = base.endsWith("/api") ? `${base}/chat` : `${base}/api/chat`;

    const body: Record<string, unknown> = {
      model: params.model,
      messages: params.messages.map((m) => ({
        role:
          m.role === "assistant"
            ? "assistant"
            : m.role === "system"
              ? "system"
              : "user",
        content: m.content,
      })),
      stream: false,
      options: { temperature: 0.2 },
    };
    if (params.jsonFormat) {
      body.format = "json";
    }

    const res = await fetchWithTimeout(
      chatUrl,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify(body),
      },
      Math.max(3000, Math.min(45000, params.timeoutMs || 45000))
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(
        "[modelClients] ollama HTTP",
        res.status,
        params.model,
        errText.slice(0, 160)
      );
      if (params.jsonFormat && (res.status === 400 || res.status === 422)) {
        return callOllama({ ...params, jsonFormat: false });
      }
      return { ok: false, error: shortErr(res.status, errText) };
    }

    const data = (await res.json().catch(() => ({}))) as {
      message?: { content?: string };
      error?: string;
    };
    if (data.error) {
      return { ok: false, error: String(data.error).slice(0, 160) };
    }
    const text = data.message?.content?.trim() || "";
    if (!text) return { ok: false, error: "empty_content" };
    return { ok: true, text };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "network_error";
    return { ok: false, error: msg.slice(0, 120) };
  }
}
