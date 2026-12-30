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
  { href: "/agents", label: "AI Team" },
  { href: "/connections", label: "Connections" },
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
  return found?.name || slug.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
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
    setSidebarOpen(false);
  }, [pathname]);

  const activeChatSlug = useMemo(() => {
    const m = pathname.match(/^\/chat\/([^/]+)/);
    return m ? normalizeLaunchSlug(decodeURIComponent(m[1])) : "";
  }, [pathname]);

  const catalogue = useMemo(() => {
    const list = LAUNCH_INTEGRATIONS.map((i) => ({
      slug: normalizeLaunchSlug(i.slug),
      name: i.name,
      category: i.category,
      isConnected: connected.has(normalizeLaunchSlug(i.slug)),
    }));
    const recentRank = new Map(recent.map((s, i) => [s, i]));
    list.sort((a, b) => {
      if (a.isConnected !== b.isConnected) return a.isConnected ? -1 : 1;
      const ra = recentRank.has(a.slug) ? recentRank.get(a.slug)! : 999;
      const rb = recentRank.has(b.slug) ? recentRank.get(b.slug)! : 999;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name);
    });
    if (!q.trim()) return list;
    const qq = q.trim().toLowerCase();
    return list.filter(
      (i) =>
        i.name.toLowerCase().includes(qq) ||
        i.slug.includes(qq) ||
        i.category.toLowerCase().includes(qq)
    );
  }, [connected, q, recent]);

  const footerActive = (href: string) =>
    pathname === href || pathname.startsWith(href + "/");

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-3 pt-4 pb-2">
        <NexaLogo
          size={26}
          href="/chat"
          wordmarkClassName="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50"
        />
        <button
          type="button"
          className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 md:hidden dark:hover:bg-zinc-800"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close sidebar"
        >
          ✕
        </button>
      </div>
      <p className="px-4 pb-2 text-[11px] text-zinc-500">
        One chat per app · connect to unlock
      </p>

      <div className="px-3 pb-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search apps…"
          className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
          App chats
        </p>
        <div className="space-y-0.5">
          {catalogue.map((item) => {
            const active = activeChatSlug === item.slug;
            return (
              <button
                key={item.slug}
                type="button"
                onClick={() => router.push(`/chat/${item.slug}`)}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition ${
                  active
                    ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
                    : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                }`}
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    item.isConnected ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-600"
                  }`}
                  title={item.isConnected ? "Connected" : "Not connected"}
                />
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                {!item.isConnected && (
                  <span className="shrink-0 text-[10px] text-zinc-400">🔒</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-zinc-200 p-2 dark:border-zinc-800">
        <nav className="grid grid-cols-3 gap-1">
          {FOOTER_NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`rounded-lg px-2 py-2 text-center text-xs font-medium transition ${
                footerActive(item.href)
                  ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
                  : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        {name && (
          <p className="mt-2 truncate px-2 text-[11px] text-zinc-400">{name}</p>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-zinc-50 dark:bg-zinc-950">
      <aside className="hidden w-[280px] shrink-0 border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 md:block">
        {sidebar}
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 h-full w-[280px] bg-white shadow-xl dark:bg-zinc-900">
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900 md:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-sm dark:border-zinc-700"
            aria-label="Open chats"
          >
            ☰
          </button>
          <NexaLogo size={22} href="/chat" wordmarkClassName="font-semibold" />
        </header>
        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
      </div>
    </div>
  );
}
