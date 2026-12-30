"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { loadOperatorState } from "@/lib/operatorStore";
import { authHeaders } from "@/lib/authHeaders";
import {
  LAUNCH_INTEGRATIONS,
  normalizeLaunchSlug,
} from "@/lib/composio/launchIntegrations";

export default function ChatIndexPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const s = loadOperatorState();
      if (!s.user) {
        router.replace("/login");
        return;
      }
      if (!s.user.onboardingCompleted) {
        router.replace("/onboarding");
        return;
      }
      try {
        // Never leave the signed-in user on an infinite "Opening chats…" screen
        // if session refresh or the provider connection lookup stalls.
        const deadline = new Promise<never>((_, reject) => {
          window.setTimeout(() => reject(new Error("Connection lookup timed out")), 8_000);
        });
        const headers = await Promise.race([authHeaders(), deadline]);
        const res = await fetch("/api/composio/connections", {
          cache: "no-store",
          headers,
          signal: AbortSignal.timeout(8_000),
        });
        const data = await res.json().catch(() => ({}));
        const connected: string[] = [];
        for (const a of data.accounts || []) {
          const st = String(a.status || "").toUpperCase();
          if (/^(ACTIVE|CONNECTED|SUCCESS|ENABLED)$/.test(st) && !a.isDisabled) {
            connected.push(normalizeLaunchSlug(a.toolkit || ""));
          }
        }
        if (!cancelled && connected[0]) {
          router.replace(`/chat/${connected[0]}`);
          return;
        }
      } catch {
        /* fall through */
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (loading) {
    return (
      <AppShell>
        <div className="flex h-full items-center justify-center text-sm text-zinc-500">
          Opening chats…
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">
          Your app chats
        </h1>
        <p className="max-w-md text-sm text-zinc-500">
          Pick an app from the sidebar. Each connection has its own chat.
          Connect an app first to unlock messaging.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {LAUNCH_INTEGRATIONS.slice(0, 8).map((i) => (
            <Link
              key={i.slug}
              href={`/chat/${normalizeLaunchSlug(i.slug)}`}
              className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 hover:border-indigo-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              {i.name}
            </Link>
          ))}
        </div>
        <Link
          href="/connections"
          className="mt-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Go to Connections
        </Link>
      </div>
    </AppShell>
  );
}
