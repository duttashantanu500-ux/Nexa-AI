"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { loadOperatorState } from "@/lib/operatorStore";
import { applyTheme, readStoredTheme } from "@/lib/theme";
import { NexaLogo } from "@/components/NexaLogo";
import { authHeaders } from "@/lib/authHeaders";
import {
  LAUNCH_INTEGRATIONS,
  normalizeLaunchSlug,
} from "@/lib/composio/launchIntegrations";
import { listRecentConnectorSlugs } from "@/lib/connectorChatStore";

const FOOTER_NAV = [
  { href: "/desk", label: "Desk" },
  { href: "/settings", label: "Settings" },
];

function friendlyName(slug: string): string {
  const found = LAUNCH_INTEGRATIONS.find(
    (i) =>
      normalizeLaunchSlug(i.slug) === normalizeLaunchSlug(slug) ||
      (i.aliases || []).some(
        (a) => normalizeLaunchSlug(a) === normalizeLaunchSlug(slug)
      )
  );
  return (
    found?.name ||
    slug.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [name, setName] = useState("");
  const [userId, setUserId] = useState("");
  const [q, setQ] = useState("");
  const [connected, setConnected] = useState<Set<string>>(new Set());
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);

  const loadConnections = useCallback(async () => {
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/composio/connections", {
        cache: "no-store",
        headers,
      });
      const data = await res.json().catch(() => ({}));
      const set = new Set<string>();
      for (const a of data.accounts || []) {
        const st = String(a.status || "").toUpperCase();
        if (
          /^(ACTIVE|CONNECTED|SUCCESS|ENABLED)$/.test(st) &&
          !a.isDisabled
        ) {
          set.add(normalizeLaunchSlug(a.toolkit || a.slug || ""));
        }
      }
      setConnected(set);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    applyTheme(readStoredTheme());
    const s = loadOperatorState();
    setName(s.user?.name || s.user?.email || "");
    setUserId(s.user?.id || "");
    if (s.user?.id) {
      setRecent(listRecentConnectorSlugs(s.user.id, 40));
    }
    void loadConnections();
  }, [loadConnections]);

  useEffect(() => {
    void loadConnections();
    if (userId) setRecent(listRecentConnectorSlugs(userId, 40));
  }, [pathname, loadConnections, userId]);

  const activeSlug = useMemo(() => {
    const m = pathname.match(/^\/chat\/([^/]+)/);
    return m ? normalizeLaunchSlug(m[1]) : "";
  }, [pathname]);

  const items = useMemo(() => {
    const all = LAUNCH_INTEGRATIONS.map((i) => ({
      slug: normalizeLaunchSlug(i.slug),
      name: i.name,
      connected: connected.has(normalizeLaunchSlug(i.slug)),
    }));
    const query = q.trim().toLowerCase();
    let filtered = query
      ? all.filter(
          (i) =>
            i.name.toLowerCase().includes(query) || i.slug.includes(query)
        )
      : all;
    const recentSet = new Set(recent.map(normalizeLaunchSlug));
    filtered = [...filtered].sort((a, b) => {
      const ac = a.connected ? 0 : 1;
      const bc = b.connected ? 0 : 1;
      if (ac !== bc) return ac - bc;
      const ar = recentSet.has(a.slug) ? 0 : 1;
      const br = recentSet.has(b.slug) ? 0 : 1;
      if (ar !== br) return ar - br;
      return a.name.localeCompare(b.name);
    });
    return filtered;
  }, [connected, q, recent]);

  const Sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex min-w-0 items-center gap-2 border-b border-zinc-200 px-3 py-3 dark:border-zinc-800">
        <NexaLogo
          size={22}
          href="/desk"
          className="min-w-0"
          wordmarkClassName="truncate font-semibold"
        />
      </div>
      <div className="px-3 py-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search apps…"
          className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
        />
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {items.map((item) => {
          const active = activeSlug === item.slug;
          return (
            <button
              key={item.slug}
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                router.push(`/chat/${item.slug}`);
              }}
              className={`mb-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2.5 text-left text-sm transition md:py-2 ${
                active
                  ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
                  : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              }`}
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  item.connected
                    ? "bg-emerald-500"
                    : "bg-zinc-300 dark:bg-zinc-600"
                }`}
                title={item.connected ? "Connected" : "Not connected"}
              />
              <span className="min-w-0 flex-1 truncate">{item.name}</span>
              {!item.connected && (
                <span className="text-[10px] text-zinc-400">lock</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="border-t border-zinc-200 p-2 dark:border-zinc-800">
        <div className="mb-1 truncate px-2 text-[11px] text-zinc-400">
          {name || "Signed in"}
        </div>
        <div className="grid grid-cols-2 gap-1">
          {FOOTER_NAV.map((item) => {
            const on =
              pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-lg px-2 py-2 text-center text-xs font-medium ${
                  on
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-[100dvh] max-h-[100dvh] touch-manipulation overflow-hidden bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
      <aside className="hidden w-64 shrink-0 border-r border-zinc-200 dark:border-zinc-800 md:block lg:w-72 xl:w-80">
        {Sidebar}
      </aside>
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Close menu"
            onClick={() => setSidebarOpen(false)}
          />
          <div className="absolute left-0 top-0 h-full w-[min(20rem,88vw)] bg-white shadow-xl dark:bg-zinc-950">
            {Sidebar}
          </div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2 md:hidden dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-lg border border-zinc-200 px-2 py-1 text-sm dark:border-zinc-700"
          >
            Menu
          </button>
          <NexaLogo
            size={20}
            href="/desk"
            wordmarkClassName="font-semibold text-sm"
          />
        </div>
        <main className="min-h-0 flex-1 overflow-hidden overscroll-contain">
          {children}
        </main>
      </div>
    </div>
  );
}
