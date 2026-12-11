import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { assertCanAddConnection } from "@/lib/composio/accounts";
import {
  composioConfigured,
  composioFetch,
  composioUserId,
} from "@/lib/composio/client";
import { getPlan, effectivePlanId, MAX_FREE_CONNECTIONS } from "@/lib/plans";
import { getUserSubscription } from "@/lib/billing";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function deepPickRedirect(obj: any, depth = 0): string | null {
  if (!obj || depth > 5) return null;
  if (typeof obj === "string") {
    if (/^https?:\/\//i.test(obj)) return obj;
    return null;
  }
  if (typeof obj !== "object") return null;

  const directKeys = [
    "redirectUrl",
    "redirect_url",
    "authorizeUrl",
    "authorize_url",
    "url",
    "link",
    "redirectUri",
    "redirect_uri",
  ];
  for (const k of directKeys) {
    const v = obj[k];
    if (typeof v === "string" && /^https?:\/\//i.test(v)) return v;
  }

  for (const v of Object.values(obj)) {
    const found = deepPickRedirect(v, depth + 1);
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
        "This app needs extra setup before sign-in works. Try Gmail, Slack, Notion, or GitHub, or try again later.",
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

async function resolveAuthConfigId(
  toolkit: string
): Promise<{ id: string | null; status?: number; error?: string }> {
  const listed = await listAuthConfigsForToolkit(toolkit);
  if (listed.length) {
    const preferred =
      listed.find(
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
      // Unique session so cancelled attempts never reuse each other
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

  const initiatedBodies = [
    {
      auth_config: { id: authConfigId },
      connection: {
        user_id: userId,
        callback_url: callbackUrl,
      },
    },
    {
      auth_config_id: authConfigId,
      user_id: userId,
      callback_url: callbackUrl,
      toolkit,
    },
  ];

  for (const body of initiatedBodies) {
    const initiated = await composioFetch(`/connected_accounts`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    lastStatus = initiated.status;
    lastMsg = String(
      initiated.data?.error?.message ||
        initiated.data?.message ||
        initiated.data?.error ||
        lastMsg
    );
    const url = deepPickRedirect(initiated.data);
    if (initiated.ok && url) {
      return {
        redirectUrl: url,
        id: initiated.data?.id ? String(initiated.data.id) : null,
        status: initiated.status,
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

async function resolveConnectionLimit(userId: string): Promise<number> {
  try {
    const sub = await getUserSubscription(userId);
    const planId = effectivePlanId(sub?.status);
    return getPlan(planId).limits.maxConnections;
  } catch {
    return MAX_FREE_CONNECTIONS;
  }
}

/** POST — start app connection (plan-aware; unique session). */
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
    const maxBodyBytes = 8 * 1024;
    if (Number(req.headers.get("content-length") || 0) > maxBodyBytes) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > maxBodyBytes) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    const userId = composioUserId(auth.userId);
    const toolkit = String(body.toolkit || body.slug || "")
      .trim()
      .toLowerCase();

    if (!userId) {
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

    const maxConnections = await resolveConnectionLimit(userId);
    const gate = await assertCanAddConnection(userId, maxConnections);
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

    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
      req.nextUrl.origin;
    const callbackUrl = `${origin}/connections?connected=${encodeURIComponent(
      toolkit
    )}&session=${encodeURIComponent(sessionId)}`;

    const authConfig = await resolveAuthConfigId(toolkit);
    if (!authConfig.id) {
      const classified = classifyProviderError(
        ("status" in authConfig ? authConfig.status : 0) || 0,
        ("error" in authConfig ? authConfig.error : "") || ""
      );
      return NextResponse.json(
        {
          ok: false,
          error: classified.userMessage,
          code: classified.code,
          step: "auth_config",
          toolkit,
          sessionId,
          lifecycle: "failed",
        },
        { status: ("status" in authConfig && authConfig.status === 401) ? 401 : 502 }
      );
    }

    const result = await createLinkSession(
      authConfig.id,
      userId,
      callbackUrl,
      toolkit,
      sessionId
    );
    if (!result.redirectUrl) {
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
      limit: gate.limit,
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
