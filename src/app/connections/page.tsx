"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/PageHeader";
import { loadOperatorState } from "@/lib/operatorStore";
import { getStableUserId } from "@/lib/sessionUser";
import { MAX_COMPOSIO_CONNECTIONS } from "@/lib/plans";
import { authHeaders } from "@/lib/authHeaders";
import { LAUNCH_INTEGRATIONS, LAUNCH_INTEGRATION_COUNT, normalizeLaunchSlug } from "@/lib/composio/launchIntegrations";

type Toolkit = {
  slug: string;
  name: string;
  logo?: string;
  description?: string;
  categories?: string[];
  launchCategory?: string;
};

type Account = {
  id: string;
  toolkit: string;
  status: string;
  isDisabled?: boolean;
  lifecycle?: string;
};

function friendlyAppName(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "App";
  const map: Record<string, string> = {
    gmail: "Gmail",
    slack: "Slack",
    notion: "Notion",
    hubspot: "HubSpot",
    github: "GitHub",
    googledrive: "Google Drive",
    googlecalendar: "Google Calendar",
    buffer: "Buffer",
    outlook: "Outlook",
    jira: "Jira",
    linear: "Linear",
    asana: "Asana",
    trello: "Trello",
    discord: "Discord",
    twitter: "X",
    linkedin: "LinkedIn",
    figma: "Figma",
    instagram: "Instagram",
    airtable: "Airtable",
    openai: "OpenAI",
    gemini: "Gemini",
    anthropic: "Anthropic",
    groqcloud: "Groq",
    perplexityai: "Perplexity",
  };
  const key = s.toLowerCase().replace(/\s+/g, "");
  if (map[key]) return map[key];
  return s
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function isFullyConnected(status: string, isDisabled?: boolean): boolean {
  if (isDisabled) return false;
  return /^(ACTIVE|CONNECTED|SUCCESS|ENABLED)$/i.test(String(status || ""));
}

function isConnecting(status: string): boolean {
  return /INITIALIZING|INITIATED|PENDING|AUTHORIZING/i.test(String(status || ""));
}

function needsAttention(status: string, isDisabled?: boolean): boolean {
  if (isDisabled) return true;
  return /EXPIRED|REVOKED|FAILED|ERROR|INACTIVE/i.test(String(status || ""));
}

function friendlyStatus(status: string, isDisabled?: boolean): string {
  if (isDisabled) return "Paused";
  const s = String(status || "").toUpperCase();
  if (/ACTIVE|CONNECTED|SUCCESS|ENABLED/.test(s)) return "Connected";
  if (/EXPIRED|REVOKED/.test(s)) return "Needs reconnect";
  if (/FAILED|ERROR/.test(s)) return "Needs attention";
  if (/INITIALIZING|INITIATED|PENDING|AUTHORIZING/.test(s)) return "Connecting…";
  return s || "Unknown";
}

function friendlyError(msg: string): string {
  const m = String(msg || "");
  if (
    /couldn.t be authorized|could not be authorized|server key|update the server key|api[_ ]?key|not configured|COMPOSIO/i.test(
      m
    )
  ) {
    return "App connections aren’t available right now. Please try again later.";
  }
  if (/limit|slot|already have/i.test(m)) {
    return `You’ve used all connection slots. Disconnect an app to free one.`;
  }
  if (/sign in required|not signed in|session expired|no session/i.test(m)) {
    return "Sign in again, then try connecting the app.";
  }
  return (
    m
      .replace(/\bComposio\b/gi, "")
      .replace(/\bOAuth\b/gi, "")
      .replace(/\bAPI[_ ]?key\b/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim() || "Something went wrong. Please try again."
  );
}

export default function ConnectionsPage() {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [q, setQ] = useState("");
  const [toolkits, setToolkits] = useState<Toolkit[]>([]);
  const [totalApps, setTotalApps] = useState(0);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [used, setUsed] = useState(0);
  const [connectionLimit, setConnectionLimit] = useState<number | null>(MAX_COMPOSIO_CONNECTIONS);
  const [loadingCat, setLoadingCat] = useState(true);
  const [loadingAcc, setLoadingAcc] = useState(true);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState("");
  const [connecting, setConnecting] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [configured, setConfigured] = useState(true);
  const [apiKeyModal, setApiKeyModal] = useState<{
    slug: string;
    message: string;
    label: string;
  } | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [apiKeySubmitting, setApiKeySubmitting] = useState(false);

  const refreshAccounts = useCallback(async (uid: string) => {
    setLoadingAcc(true);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/composio/connections", { cache: "no-store", headers });
      const data = await res.json().catch(() => ({}));
      setConfigured(data.configured !== false);
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      setUsed(typeof data.used === "number" ? data.used : 0);
      if (data.unlimited) setConnectionLimit(null);
      else if (typeof data.limit === "number") setConnectionLimit(data.limit);
      if (data.error && data.configured === false) {
        setError(friendlyError(String(data.error)));
      }
    } catch {
      setAccounts([]);
    }
    setLoadingAcc(false);
  }, []);

  const loadCatalogue = useCallback(async (query: string) => {
    setLoadingCat(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(
        `/api/composio/toolkits?limit=2000&q=${encodeURIComponent(query)}`,
        { cache: "no-store", headers }
      );
      const data = await res.json().catch(() => ({}));
      if (!data.ok) {
        setConfigured(false);
        setError(friendlyError(data.error || "Could not load apps."));
        setToolkits([]);
        setTotalApps(0);
      } else {
        const liveList = Array.isArray(data.toolkits) ? data.toolkits : [];
        const bySlug = new Map<string, Toolkit>();
        for (const t of liveList) {
          const slug = normalizeLaunchSlug(String(t.slug || t.name || ""));
          if (!slug) continue;
          bySlug.set(slug, {
            slug,
            name: t.name || friendlyAppName(slug),
            logo: t.logo || t.meta?.logo || undefined,
            description: t.description || "",
            categories: t.categories,
            launchCategory: t.launchCategory,
          });
        }
        for (const li of LAUNCH_INTEGRATIONS) {
          const slug = normalizeLaunchSlug(li.slug);
          if (!bySlug.has(slug)) {
            bySlug.set(slug, {
              slug,
              name: li.name || friendlyAppName(slug),
              description: "",
              launchCategory: li.category,
            });
          } else {
            const existing = bySlug.get(slug)!;
            if (!existing.launchCategory && li.category) existing.launchCategory = li.category;
          }
        }
        let list = Array.from(bySlug.values());
        if (query.trim()) {
          const qq = query.trim().toLowerCase();
          list = list.filter(
            (t) =>
              t.slug.includes(qq) ||
              t.name.toLowerCase().includes(qq) ||
              (t.description || "").toLowerCase().includes(qq)
          );
        }
        list.sort((a, b) => a.name.localeCompare(b.name));
        setToolkits(list);
        setTotalApps(list.length || LAUNCH_INTEGRATION_COUNT);
      }
    } catch {
      setToolkits([]);
      setTotalApps(0);
    }
    setLoadingCat(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const op = loadOperatorState();
      // AppState has user: UserProfile | null — id lives on user, not top-level userId
      const uid = op?.user?.id || (await getStableUserId()) || "";
      if (cancelled) return;
      setUserId(uid);
      if (!uid) {
        setLoadingAcc(false);
        setLoadingCat(false);
        setError("Sign in to manage app connections.");
        return;
      }
      await Promise.all([refreshAccounts(uid), loadCatalogue("")]);
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshAccounts, loadCatalogue]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadCatalogue(q);
    }, 250);
    return () => clearTimeout(t);
  }, [q, loadCatalogue]);

  const connectedSlugs = useMemo(() => {
    const s = new Set<string>();
    for (const a of accounts) {
      if (isFullyConnected(a.status, a.isDisabled)) s.add(String(a.toolkit || "").toLowerCase());
    }
    return s;
  }, [accounts]);

  const remaining =
    connectionLimit == null ? null : Math.max(0, connectionLimit - used);

  const connect = async (slug: string) => {
    if (!userId || connecting) return;
    if (connectionLimit != null && Number.isFinite(connectionLimit) && used >= connectionLimit) {
      setBanner(
        `You’ve used all ${connectionLimit} connection slots. Disconnect an app to free one.`
      );
      return;
    }
    setConnecting(slug);
    setBanner("");
    setError("");
    try {
      const headers = await authHeaders({ "Content-Type": "application/json" });

      const incomplete = accounts.filter(
        (a) =>
          a.toolkit.toLowerCase() === String(slug).toLowerCase() &&
          isConnecting(a.status)
      );
      for (const a of incomplete) {
        try {
          await fetch("/api/composio/disconnect", {
            method: "POST",
            headers,
            body: JSON.stringify({ connectedAccountId: a.id }),
          });
        } catch {
          /* continue */
        }
      }

      const postConnect = async (payload: Record<string, unknown>) => {
        const res = await fetch("/api/composio/connect", {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        });
        return { res, data: await res.json().catch(() => ({})) };
      };

      const { data } = await postConnect({ toolkit: slug });
      const redirectUrl = data.redirectUrl || data.redirect_url;
      if (redirectUrl && typeof redirectUrl === "string") {
        window.location.assign(String(redirectUrl));
        return;
      }

      if (data.needsCredentials || data.authScheme === "API_KEY") {
        const label = friendlyAppName(slug);
        setApiKeyModal({
          slug,
          label,
          message:
            data.message ||
            `${label} uses an API key (not browser sign-in). Paste your API key to connect.`,
        });
        setApiKeyInput("");
        return;
      }

      if (data.ok && data.connected) {
        setBanner(`${friendlyAppName(slug)} connected.`);
        await refreshAccounts(userId);
        return;
      }

      setError(friendlyError(data.error || "Could not open the sign-in page for this app."));
    } catch {
      setError("Could not start connection. Please try again.");
    } finally {
      setConnecting(null);
    }
  };

  const submitApiKey = async () => {
    if (!apiKeyModal || !userId) return;
    const key = apiKeyInput.trim();
    if (!key) {
      setError("Paste an API key to continue.");
      return;
    }
    setApiKeySubmitting(true);
    setError("");
    setBanner("");
    try {
      const headers = await authHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/composio/connect", {
        method: "POST",
        headers,
        body: JSON.stringify({ toolkit: apiKeyModal.slug, apiKey: key }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok && (data.connected || data.lifecycle === "connected")) {
        setBanner(`${apiKeyModal.label} connected with your API key.`);
        setApiKeyModal(null);
        setApiKeyInput("");
        await refreshAccounts(userId);
        return;
      }
      setError(friendlyError(data.error || "Could not connect with that API key."));
    } catch {
      setError("Could not connect with that API key. Please try again.");
    } finally {
      setApiKeySubmitting(false);
      setConnecting(null);
    }
  };

  const disconnect = async (id: string) => {
    if (!userId || disconnecting) return;
    setDisconnecting(id);
    setError("");
    try {
      const headers = await authHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/composio/disconnect", {
        method: "POST",
        headers,
        body: JSON.stringify({ userId, connectedAccountId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        setError(friendlyError(data.error || "Could not disconnect."));
      } else {
        setBanner("App disconnected.");
        await refreshAccounts(userId);
      }
    } catch {
      setError("Could not disconnect. Please try again.");
    } finally {
      setDisconnecting(null);
    }
  };

  const slotsFull = connectionLimit != null && used >= connectionLimit;

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
        <PageHeader
          title="Connections"
          subtitle="Link the apps your AI employees may use. Free plan has a limited number of connection slots."
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-500">
          <span>
            {connectionLimit == null
              ? `${used} connected · unlimited slots`
              : `${used} / ${connectionLimit} used · ${remaining} remaining`}
          </span>
          <span>{totalApps || LAUNCH_INTEGRATION_COUNT} apps in catalogue</span>
        </div>

        {banner && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            {banner}
          </div>
        )}
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
            {error}
          </div>
        )}

        {accounts.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">Your connections</h2>
            <div className="space-y-2">
              {accounts.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-700 dark:bg-zinc-900"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
                      {friendlyAppName(a.toolkit)}
                    </p>
                    <p className="text-xs text-zinc-500">{friendlyStatus(a.status, a.isDisabled)}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {needsAttention(a.status, a.isDisabled) && (
                      <button
                        type="button"
                        disabled={connecting === a.toolkit || !configured}
                        onClick={() => void connect(a.toolkit)}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                      >
                        Reconnect
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={disconnecting === a.id}
                      onClick={() => void disconnect(a.id)}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {disconnecting === a.id ? "…" : "Disconnect"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search apps…"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-50"
            />
          </div>

          {loadingCat ? (
            <p className="text-sm text-zinc-500">Loading apps…</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {toolkits.map((t) => {
                const connected = connectedSlugs.has(t.slug.toLowerCase());
                const label = t.name || friendlyAppName(t.slug);
                return (
                  <div
                    key={t.slug}
                    className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    <div className="flex gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-zinc-100 dark:bg-zinc-800">
                        {t.logo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={t.logo}
                            alt=""
                            width={28}
                            height={28}
                            className="h-7 w-7 object-contain"
                            loading="lazy"
                            onError={(e) => {
                              (e.target as HTMLImageElement).style.display = "none";
                            }}
                          />
                        ) : (
                          <span className="text-xs font-semibold text-zinc-500">
                            {label.slice(0, 2)}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">{label}</p>
                            {t.launchCategory && (
                              <p className="text-[11px] text-zinc-400">{t.launchCategory}</p>
                            )}
                          </div>
                          {connected ? (
                            <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                              Connected
                            </span>
                          ) : null}
                        </div>
                        {t.description ? (
                          <p className="mt-1 line-clamp-2 text-xs text-zinc-500">{t.description}</p>
                        ) : null}
                        <div className="mt-2">
                          <button
                            type="button"
                            disabled={
                              connected ||
                              connecting === t.slug ||
                              !configured ||
                              (slotsFull && !connected)
                            }
                            onClick={() => void connect(t.slug)}
                            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {connecting === t.slug
                              ? "Connecting…"
                              : connected
                                ? "Connected"
                                : slotsFull
                                  ? "Slots full"
                                  : "Connect"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {apiKeyModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                Connect {apiKeyModal.label}
              </h3>
              <p className="mt-1 text-sm text-zinc-500">{apiKeyModal.message}</p>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Paste API key"
                className="mt-3 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-50"
                autoFocus
              />
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setApiKeyModal(null);
                    setApiKeyInput("");
                    setConnecting(null);
                  }}
                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={apiKeySubmitting || !apiKeyInput.trim()}
                  onClick={() => void submitApiKey()}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {apiKeySubmitting ? "Connecting…" : "Connect"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
