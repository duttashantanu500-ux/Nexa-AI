"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { loadOperatorState } from "@/lib/operatorStore";
import {
  LAUNCH_INTEGRATIONS,
  normalizeLaunchSlug,
} from "@/lib/composio/launchIntegrations";
import { listRecentConnectorSlugs } from "@/lib/connectorChatStore";
import { authHeaders } from "@/lib/authHeaders";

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
      const uid = s.user.id || "";
      const recent = listRecentConnectorSlugs(uid, 1);
      if (recent[0]) {
        router.replace(`/chat/${normalizeLaunchSlug(recent[0])}`);
        return;
      }
      try {
        const headers = await authHeaders();
        const res = await fetch("/api/composio/connections", {
          cache: "no-store",
          headers,
        });
        const data = await res.json().catch(() => ({}));
        for (const a of data.accounts || []) {
          const st = String(a.status || "").toUpperCase();
          if (/^(ACTIVE|CONNECTED|SUCCESS|ENABLED)$/.test(st) && !a.isDisabled) {
            const slug = normalizeLaunchSlug(a.toolkit || a.slug || "");
            if (slug) {
              router.replace(`/chat/${slug}`);
              return;
            }
          }
        }
      } catch {
        /* show picker */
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
          Pick an app from the sidebar. Each connection has its own private chat.
          Connect inside that chat — chats never mix.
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
          href="/desk"
          className="mt-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Back to Desk
        </Link>
      </div>
    </AppShell>
  );
}
