/**
 * Server-oriented Composio helpers using REST only.
 * Do not import @composio/core here — it pulls node: builtins into client bundles
 * when this module is reached from shared lib code.
 */

const BASES = [
  "https://backend.composio.dev/api/v3.1",
  "https://backend.composio.dev/api/v3",
] as const;

/** Strip quotes/whitespace people often paste into Vercel env. */
function normalizeKey(raw: string): string {
  let k = String(raw || "").trim();
  if (
    (k.startsWith('"') && k.endsWith('"')) ||
    (k.startsWith("'") && k.endsWith("'"))
  ) {
    k = k.slice(1, -1).trim();
  }
  if (/^bearer\s+/i.test(k)) k = k.replace(/^bearer\s+/i, "").trim();
  return k;
}

export function composioConfigured(): boolean {
  return Boolean(normalizeKey(process.env.COMPOSIO_API_KEY || ""));
}

export function composioApiKey(): string {
  return normalizeKey(process.env.COMPOSIO_API_KEY || "");
}

/** Map Nexa user id → Composio userId (1:1 isolation). */
export function composioUserId(nexaUserId: string): string {
  return String(nexaUserId || "").trim();
}

function authHeaderSets(key: string): Record<string, string>[] {
  const sets: Record<string, string>[] = [{ "x-api-key": key }];
  if (/^org[_-]?/i.test(key) || key.length > 40) {
    sets.push({ "x-org-api-key": key });
  }
  if (/^uak_/i.test(key)) {
    sets.unshift({ "x-user-api-key": key });
  }
  return sets;
}

export async function composioFetch(
  path: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: any }> {
  const key = composioApiKey();
  if (!key) return { ok: false, status: 0, data: { message: "App connections are not configured." } };

  let last: { ok: boolean; status: number; data: any } = {
    ok: false,
    status: 0,
    data: {},
  };

  for (const base of BASES) {
    for (const auth of authHeaderSets(key)) {
      try {
        const res = await fetch(`${base}${path}`, {
          ...init,
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            ...auth,
            ...(init?.headers || {}),
          },
          cache: "no-store",
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) return { ok: true, status: res.status, data };
        last = { ok: false, status: res.status, data };
        // Auth failure: try next header style before next base
        if (res.status === 401 || res.status === 403) continue;
        // 404: try next base/path style
        if (res.status === 404) continue;
        // Other client errors: still try alternate bases once, then return
        if (res.status >= 400 && res.status < 500) {
          // keep trying bases for wrong-version paths
          continue;
        }
      } catch {
        /* try next */
      }
    }
  }
  return last.status ? last : { ok: false, status: 401, data: { message: "unauthorized" } };
}

function extractError(data: any): string {
  if (!data) return "Could not run this app action.";
  if (typeof data === "string") return data;
  const nested = data.error;
  if (typeof nested === "string") return nested;
  if (nested && typeof nested === "object") {
    return String(nested.message || nested.error || nested.msg || "Action failed");
  }
  return String(data.message || data.msg || data.detail || "Could not run this app action.");
}

function isPayloadFailure(data: any): boolean {
  if (!data || typeof data !== "object") return false;
  if (data.successful === false) return true;
  if (data.error) return true;
  return false;
}

/**
 * Execute a tool via Composio REST for ANY connected toolkit.
 * Tries structured arguments first, then natural-language `text` fallback
 * (supported by Composio v3.1 when args are incomplete).
 */
export async function executeComposioTool(params: {
  toolSlug: string;
  userId: string;
  arguments?: Record<string, unknown>;
  connectedAccountId?: string;
  /** Optional natural-language task — used as fallback if structured args fail */
  text?: string;
}): Promise<{ ok: boolean; data?: any; error?: string }> {
  const toolSlug = String(params.toolSlug || "").trim();
  const userId = String(params.userId || "").trim();
  if (!toolSlug) {
    return { ok: false, error: "No action was selected for this app." };
  }
  if (!composioConfigured()) {
    return { ok: false, error: "App connections are not configured on the server." };
  }

  const accountId = params.connectedAccountId
    ? String(params.connectedAccountId).trim()
    : "";
  const args = params.arguments && typeof params.arguments === "object"
    ? params.arguments
    : {};
  const text = String(params.text || "").trim();

  const baseIdentity: Record<string, unknown> = {
    user_id: userId,
    entity_id: userId,
    version: "latest",
  };
  if (accountId) {
    baseIdentity.connected_account_id = accountId;
    baseIdentity.connectedAccountId = accountId;
  }

  const bodies: Record<string, unknown>[] = [];
  // 1) Structured arguments (preferred)
  bodies.push({ ...baseIdentity, arguments: args });
  // 2) Empty args object still required by some tools
  if (Object.keys(args).length) {
    bodies.push({ ...baseIdentity, arguments: {} });
  }
  // 3) Natural language fallback (mutually exclusive with arguments per API)
  if (text) {
    bodies.push({ ...baseIdentity, text });
  }

  const paths = [
    `/tools/execute/${encodeURIComponent(toolSlug)}`,
    `/tools/${encodeURIComponent(toolSlug)}/execute`,
  ];

  let lastError = "Could not run this app action.";
  let lastData: any = null;

  for (const path of paths) {
    for (const body of bodies) {
      const res = await composioFetch(path, {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (res.ok) {
        if (isPayloadFailure(res.data)) {
          lastData = res.data;
          lastError = extractError(res.data);
          continue;
        }
        return { ok: true, data: res.data };
      }
      lastData = res.data;
      lastError = extractError(res.data);
    }
  }

  // Generic body with tool_slug (older paths)
  for (const body of bodies) {
    const res = await composioFetch(`/tools/execute`, {
      method: "POST",
      body: JSON.stringify({ tool_slug: toolSlug, ...body }),
    });
    if (res.ok) {
      if (isPayloadFailure(res.data)) {
        lastData = res.data;
        lastError = extractError(res.data);
        continue;
      }
      return { ok: true, data: res.data };
    }
    lastData = res.data;
    lastError = extractError(res.data);
  }

  // Humanize common connection failures
  const lower = String(lastError || "").toLowerCase();
  if (/not connected|no connected account|connected account/i.test(lower)) {
    lastError =
      "This app is not fully connected for your account. Disconnect and connect again in this chat.";
  } else if (/unauthorized|forbidden|401|403/i.test(lower)) {
    lastError =
      "Permission was denied. Reconnect the app and allow access when prompted.";
  } else if (/not found|unknown tool|invalid tool/i.test(lower)) {
    lastError =
      "This app is connected, but that read is not available right now. Try a simpler request like “list latest”.";
  }

  return { ok: false, data: lastData, error: lastError };
}
