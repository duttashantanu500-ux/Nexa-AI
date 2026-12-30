import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { assertCanAddConnection } from "@/lib/composio/accounts";
import {
  composioConfigured,
  composioFetch,
  composioUserId,
} from "@/lib/composio/client";
import {
  getPlanLimitsForUser,
  MAX_FREE_CONNECTIONS,
} from "@/lib/plans";
import { getUserSubscription } from "@/lib/billing";
import { requireAuthUser } from "@/lib/apiAuth";
import { readBoundedJsonObject } from "@/lib/readBoundedJson";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Launch-catalogue apps that typically use API key / bearer / basic (not browser OAuth). */
const CUSTOM_OAUTH_TOOLKITS = new Set(["linkedin_ads"]);

const API_KEY_TOOLKITS = new Set([
  "openai",
  "anthropic",
  "gemini",
  "perplexityai",
  "groqcloud",
  "cohere",
  "mistral_ai",
  "huggingface",
  "replicate",
  "elevenlabs",
  "sendgrid",
  "mailgun",
  "resend",
  "twilio",
  "postgresql",
  "mysql",
  "supabase",
  "firebase",
  "shopify",
  "woocommerce",
  "stripe",
  "postman",
  "dockerhub",
  "semrush",
  "ahrefs",
]);

function deepPickRedirect(obj: any, depth = 0): string | null {
  if (!obj || depth > 5 || typeof obj !== "object") return null;
  const direct = obj.redirect_url || obj.redirectUrl;
  if (typeof direct === "string") {
    try {
      const parsed = new URL(direct);
      if (
        parsed.protocol === "https:" &&
        parsed.hostname === "connect.composio.dev" &&
        parsed.pathname.startsWith("/link/")
      ) {
        return parsed.toString();
      }
    } catch {
      return null;
    }
  }
  for (const value of Object.values(obj)) {
    const found = deepPickRedirect(value, depth + 1);
    if (found) return found;
  }
  return null;
}

function extractAuthConfigId(data: any): string | null {
  if (!data || typeof data !== "object") return null;
  const candidates = [
    data.id,
    data.nanoid,
    data.auth_config_id,
    data.authConfigId,
    data.auth_config?.id,
    data.auth_config?.nanoid,
    data.authConfig?.id,
    data.data?.id,
    data.data?.auth_config?.id,
  ];
  for (const c of candidates) {
    if (c) return String(c);
  }
  return null;
}

function toolkitSlugOf(a: any): string {
  return String(
    a?.toolkit?.slug ||
      a?.toolkit_slug ||
      a?.appName ||
      a?.app ||
      a?.app_name ||
      ""
  )
    .trim()
    .toLowerCase();
}

function extractItems(data: any): any[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  for (const k of ["items", "data", "auth_configs", "results", "records"]) {
    if (Array.isArray(data[k])) return data[k];
  }
  if (data.data && Array.isArray(data.data.items)) return data.data.items;
  return [];
}

function classifyProviderError(
  status: number,
  message: string
): { code: string; userMessage: string } {
  const m = String(message || "").toLowerCase();
  if (status === 401 || /unauthorized|invalid api key|authentication/i.test(m)) {
    return {
      code: "provider_unauthorized",
      userMessage:
        "App connections couldn’t be authorized by the server. Please try again later or contact support.",
    };
  }
  if (status === 403 || /forbidden|permission/i.test(m)) {
    return {
      code: "provider_forbidden",
      userMessage:
        "This app isn’t allowed for your workspace yet. Try another app or contact support.",
    };
  }
  if (/custom.?auth|auth.?config|client.?id|oauth.?app|not supported|managed auth/i.test(m)) {
    return {
      code: "needs_custom_oauth",
      userMessage:
        "This app needs an API key or extra setup. Enter your key when prompted, or try Gmail/Slack/Notion/GitHub.",
    };
  }
  if (/rate.?limit|too many/i.test(m)) {
    return {
      code: "rate_limited",
      userMessage: "Too many connection attempts. Wait a moment and try again.",
    };
  }
  return {
    code: "link_failed",
    userMessage:
      "Couldn’t open the sign-in page for that app. Try another app or try again in a moment.",
  };
}

async function listAuthConfigsForToolkit(toolkit: string): Promise<any[]> {
  const tk = toolkit.toLowerCase();
  const queries = [
    `/auth_configs?toolkit_slug=${encodeURIComponent(tk)}&limit=20`,
    `/auth_configs?toolkit=${encodeURIComponent(tk)}&limit=20`,
  ];

  for (const path of queries) {
    const res = await composioFetch(path);
    if (!res.ok) continue;
    const items = extractItems(res.data);
    const matched = items.filter((a: any) => toolkitSlugOf(a) === tk);
    if (matched.length) return matched;
  }

  const all = await composioFetch(`/auth_configs?limit=100`);
  if (all.ok) {
    return extractItems(all.data).filter((a: any) => toolkitSlugOf(a) === tk);
  }
  return [];
}

async function createManagedAuthConfig(
  toolkit: string
): Promise<{ id: string | null; status?: number; error?: string }> {
  const tk = toolkit.toLowerCase();
  const bodies = [
    {
      toolkit: { slug: tk },
      auth_config: {
        type: "use_composio_managed_auth",
        name: `${tk}-nexa-${Date.now()}`,
      },
    },
    {
      toolkit: { slug: tk },
      auth_config: { type: "use_composio_managed_auth" },
    },
    { toolkit: { slug: tk } },
  ];

  let lastStatus = 0;
  let lastMsg = "";

  for (const body of bodies) {
    const created = await composioFetch(`/auth_configs`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    lastStatus = created.status;
    lastMsg = String(
      created.data?.error?.message ||
        created.data?.message ||
        created.data?.error ||
        ""
    );
    const id = extractAuthConfigId(created.data);
    const respSlug = toolkitSlugOf(created.data?.toolkit || created.data);
    if (created.ok && id && (!respSlug || respSlug === tk)) {
      return { id, status: created.status };
    }

    if (/exist|already|duplicate/i.test(lastMsg)) {
      const listed = await listAuthConfigsForToolkit(tk);
      const existing = extractAuthConfigId(listed[0]);
      if (existing) return { id: existing };
    }
  }

  const listed = await listAuthConfigsForToolkit(tk);
  const existing = extractAuthConfigId(listed[0]);
  if (existing) return { id: existing };

  return {
    id: null,
    status: lastStatus,
    error: lastMsg || "Could not prepare sign-in for this app.",
  };
}

async function createApiKeyAuthConfig(
  toolkit: string
): Promise<{ id: string | null; status?: number; error?: string }> {
  const tk = toolkit.toLowerCase();
  const listed = await listAuthConfigsForToolkit(tk);
  if (listed.length) {
    const preferred = listed.find((a: any) =>
      /API_KEY|BEARER|BASIC/i.test(String(a.auth_scheme || a.authScheme || ""))
    );
    const id = extractAuthConfigId(preferred);
    if (id) return { id };
  }

  const bodies = [
    {
      toolkit: { slug: tk },
      auth_config: {
        type: "use_custom_auth",
        auth_scheme: "API_KEY",
        name: `${tk}-nexa-apikey-${Date.now()}`,
      },
    },
    {
      toolkit: { slug: tk },
      auth_config: {
        type: "use_custom_auth",
        authScheme: "API_KEY",
        name: `${tk}-nexa-apikey-${Date.now()}`,
      },
    },
  ];

  let lastStatus = 0;
  let lastMsg = "";
  for (const body of bodies) {
    const created = await composioFetch(`/auth_configs`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    lastStatus = created.status;
    lastMsg = String(
      created.data?.error?.message ||
        created.data?.message ||
        created.data?.error ||
        ""
    );
    const id = extractAuthConfigId(created.data);
    if (created.ok && id) return { id, status: created.status };
  }

  return {
    id: null,
    status: lastStatus,
    error: lastMsg || "Could not prepare API key connection for this app.",
  };
}

async function resolveAuthConfigId(
  toolkit: string
): Promise<{ id: string | null; status?: number; error?: string }> {
  const listed = await listAuthConfigsForToolkit(toolkit);
  if (listed.length) {
    const preferred = CUSTOM_OAUTH_TOOLKITS.has(toolkit.toLowerCase())
      ? listed.find((a: any) => a.is_composio_managed !== true && a.isComposioManaged !== true && !/composio|managed|default/i.test(String(a.name || a.type || a.auth_scheme || "")))
      : listed.find(
          (a: any) =>
            a.is_composio_managed === true ||
            a.isComposioManaged === true ||
            /composio|managed|default|nexa/i.test(
              String(a.name || a.type || a.auth_scheme || "")
            )
        ) || listed[0];
    const id = extractAuthConfigId(preferred);
    if (id) return { id };
  }
  if (CUSTOM_OAUTH_TOOLKITS.has(toolkit.toLowerCase())) {
    return { id: null, error: "This app requires a customer-configured OAuth app." };
  }
  return createManagedAuthConfig(toolkit);
}

async function createLinkSession(
  authConfigId: string,
  userId: string,
  callbackUrl: string,
  toolkit: string,
  sessionId: string
): Promise<{
  redirectUrl: string | null;
  id: string | null;
  status?: number;
  error?: string;
  rawMessage?: string;
}> {
  const bodies = [
    {
      auth_config_id: authConfigId,
      user_id: userId,
      callback_url: callbackUrl,
      metadata: { nexa_session: sessionId, toolkit },
    },
    {
      auth_config_id: authConfigId,
      user_id: userId,
      callback_url: callbackUrl,
    },
    {
      auth_config_id: authConfigId,
      user_id: userId,
    },
  ];

  let lastStatus = 0;
  let lastMsg = "";

  for (const body of bodies) {
    const link = await composioFetch(`/connected_accounts/link`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    lastStatus = link.status;
    lastMsg = String(
      link.data?.error?.message || link.data?.message || link.data?.error || ""
    );
    const url = deepPickRedirect(link.data);
    if (link.ok && url) {
      return {
        redirectUrl: url,
        id:
          link.data?.connected_account_id ||
          link.data?.connectedAccountId ||
          link.data?.id ||
          null,
        status: link.status,
      };
    }
  }

  return {
    redirectUrl: null,
    id: null,
    status: lastStatus,
    error: lastMsg || "Couldn’t open the sign-in page for that app.",
    rawMessage: lastMsg,
  };
}

async function connectWithApiKey(params: {
  toolkit: string;
  userId: string;
  apiKey: string;
}): Promise<{ ok: true; id: string | null } | { ok: false; error: string; status?: number }> {
  const authConfig = await createApiKeyAuthConfig(params.toolkit);
  if (!authConfig.id) {
    return {
      ok: false,
      error:
        authConfig.error ||
        "This app needs an API key, but connection setup failed. Try again later.",
      status: authConfig.status,
    };
  }

  const bodies = [
    {
      auth_config: { id: authConfig.id },
      connection: {
        user_id: params.userId,
        state: {
          authScheme: "API_KEY",
          val: { api_key: params.apiKey, generic_api_key: params.apiKey },
        },
      },
    },
    {
      auth_config_id: authConfig.id,
      user_id: params.userId,
      data: { api_key: params.apiKey },
    },
    {
      auth_config_id: authConfig.id,
      user_id: params.userId,
      config: { api_key: params.apiKey },
    },
  ];

  let lastMsg = "";
  let lastStatus = 0;
  for (const body of bodies) {
    const res = await composioFetch(`/connected_accounts`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    lastStatus = res.status;
    lastMsg = String(
      res.data?.error?.message || res.data?.message || res.data?.error || ""
    );
    if (res.ok) {
      const id =
        res.data?.id ||
        res.data?.connected_account_id ||
        res.data?.connectedAccountId ||
        null;
      return { ok: true, id: id ? String(id) : null };
    }
  }

  return {
    ok: false,
    error:
      lastMsg ||
      "Could not save that API key. Check the key and try again.",
    status: lastStatus,
  };
}

function isApiKeyToolkit(toolkit: string): boolean {
  return API_KEY_TOOLKITS.has(toolkit.toLowerCase());
}

async function resolveConnectionLimit(nexaUserId: string): Promise<number> {
  try {
    const sub = await getUserSubscription(nexaUserId);
    return getPlanLimitsForUser(nexaUserId, sub?.status).maxConnections;
  } catch {
    return MAX_FREE_CONNECTIONS;
  }
}

/** POST — start app connection (OAuth redirect or API-key credential flow). */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const sessionId = randomUUID();

  if (!composioConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "App connections aren’t available right now. Please try again later.",
        sessionId,
        lifecycle: "failed",
      },
      { status: 503 }
    );
  }

  try {
    const parsed = await readBoundedJsonObject(req, 16 * 1024);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.message }, { status: parsed.status });
    const body = parsed.body as any;
    const composioUid = composioUserId(auth.userId);
    const toolkit = String(body.toolkit || body.slug || "")
      .trim()
      .toLowerCase();
    const apiKey = String(
      body.apiKey || body.api_key || body.credentials?.api_key || ""
    ).trim();

    if (!composioUid) {
      return NextResponse.json(
        {
          ok: false,
          error: "Sign in required.",
          sessionId,
          lifecycle: "failed",
        },
        { status: 401 }
      );
    }
    if (!toolkit) {
      return NextResponse.json(
        {
          ok: false,
          error: "Choose an app to connect.",
          sessionId,
          lifecycle: "failed",
        },
        { status: 400 }
      );
    }

    const maxConnections = await resolveConnectionLimit(auth.userId);
    const gate = await assertCanAddConnection(composioUid, maxConnections);
    if (!gate.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: gate.message,
          used: gate.used,
          limit: gate.limit,
          sessionId,
          lifecycle: "failed",
        },
        { status: gate.reason === "unavailable" ? 503 : 403 }
      );
    }

    // —— API key / bearer toolkits (OpenAI, Gemini, DBs, …) ——
    if (isApiKeyToolkit(toolkit)) {
      if (!apiKey) {
        return NextResponse.json({
          ok: true,
          needsCredentials: true,
          authScheme: "API_KEY",
          toolkit,
          sessionId,
          fields: [
            {
              name: "api_key",
              label: `${toolkit} API key`,
              type: "password",
              required: true,
            },
          ],
          message: `This app uses an API key (not a browser sign-in). Paste your ${toolkit} API key to connect.`,
        });
      }

      const connected = await connectWithApiKey({
        toolkit,
        userId: composioUid,
        apiKey,
      });
      if (!connected.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: connected.error,
            code: "api_key_failed",
            toolkit,
            sessionId,
            lifecycle: "failed",
          },
          { status: connected.status === 401 ? 401 : 502 }
        );
      }

      return NextResponse.json({
        ok: true,
        connected: true,
        toolkit,
        connectionRequestId: connected.id,
        sessionId,
        lifecycle: "connected",
        used: gate.used + 1,
        limit: Number.isFinite(gate.limit) ? gate.limit : null,
        unlimited: !Number.isFinite(gate.limit),
        message: `${toolkit} connected with your API key.`,
      });
    }

    // —— OAuth toolkits ——
    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
      req.nextUrl.origin;
    const callbackUrl = `${origin}/connections?connected=${encodeURIComponent(
      toolkit
    )}&session=${encodeURIComponent(sessionId)}`;

    const authConfig = await resolveAuthConfigId(toolkit);
    if (!authConfig.id) {
      if (CUSTOM_OAUTH_TOOLKITS.has(toolkit)) {
        return NextResponse.json({
          ok: false,
          needsCustomOAuth: true,
          code: "needs_custom_oauth",
          toolkit,
          sessionId,
          lifecycle: "failed",
          error: "LinkedIn Ads needs a configured OAuth app before users can connect it. API keys are not a supported fallback.",
        }, { status: 422 });
      }
      // Fallback: treat as API-key app if managed OAuth cannot be created
      if (!apiKey) {
        return NextResponse.json({
          ok: true,
          needsCredentials: true,
          authScheme: "API_KEY",
          toolkit,
          sessionId,
          fields: [
            {
              name: "api_key",
              label: `${toolkit} API key`,
              type: "password",
              required: true,
            },
          ],
          message: `Browser sign-in isn’t available for ${toolkit}. Paste an API key to connect instead.`,
        });
      }
      const connected = await connectWithApiKey({
        toolkit,
        userId: composioUid,
        apiKey,
      });
      if (!connected.ok) {
        const classified = classifyProviderError(
          authConfig.status || 0,
          authConfig.error || ""
        );
        return NextResponse.json(
          {
            ok: false,
            error: connected.error || classified.userMessage,
            code: classified.code,
            step: "auth_config",
            toolkit,
            sessionId,
            lifecycle: "failed",
          },
          { status: 502 }
        );
      }
      return NextResponse.json({
        ok: true,
        connected: true,
        toolkit,
        connectionRequestId: connected.id,
        sessionId,
        lifecycle: "connected",
        message: `${toolkit} connected with your API key.`,
      });
    }

    const result = await createLinkSession(
      authConfig.id,
      composioUid,
      callbackUrl,
      toolkit,
      sessionId
    );
    if (!result.redirectUrl) {
      if (CUSTOM_OAUTH_TOOLKITS.has(toolkit)) {
        return NextResponse.json({
          ok: false,
          needsCustomOAuth: true,
          code: "needs_custom_oauth",
          toolkit,
          sessionId,
          lifecycle: "failed",
          error: "LinkedIn Ads OAuth setup is not ready. Check the configured OAuth app and its permissions; an API key cannot replace this sign-in.",
        }, { status: 422 });
      }
      // Link failed — offer API key path when possible
      if (!apiKey) {
        return NextResponse.json({
          ok: true,
          needsCredentials: true,
          authScheme: "API_KEY",
          toolkit,
          sessionId,
          fields: [
            {
              name: "api_key",
              label: `${toolkit} API key`,
              type: "password",
              required: true,
            },
          ],
          message: `Could not open browser sign-in for ${toolkit}. You can paste an API key instead.`,
        });
      }
      const classified = classifyProviderError(
        result.status || 0,
        result.rawMessage || result.error || ""
      );
      return NextResponse.json(
        {
          ok: false,
          error: classified.userMessage,
          code: classified.code,
          step: "link",
          toolkit,
          sessionId,
          lifecycle: "failed",
        },
        { status: result.status === 401 ? 401 : 502 }
      );
    }

    const remaining = Number.isFinite(gate.limit)
      ? Math.max(0, gate.limit - gate.used)
      : null;

    return NextResponse.json({
      ok: true,
      redirectUrl: result.redirectUrl,
      connectionRequestId: result.id,
      toolkit,
      sessionId,
      lifecycle: "connecting",
      used: gate.used,
      limit: Number.isFinite(gate.limit) ? gate.limit : null,
      unlimited: !Number.isFinite(gate.limit),
      remaining,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: "Could not start connection. Please try again.",
        sessionId,
        lifecycle: "failed",
      },
      { status: 500 }
    );
  }
}
