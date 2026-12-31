"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { loadOperatorState } from "@/lib/operatorStore";
import {
  LAUNCH_INTEGRATIONS,
  normalizeLaunchSlug,
} from "@/lib/composio/launchIntegrations";
import { listRecentConnectorSlugs, loadConnectorThread } from "@/lib/connectorChatStore";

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

type RecentAction = {
  slug: string;
  name: string;
  preview: string;
  updatedAt: string;
};

export default function DeskPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [isNew, setIsNew] = useState(true);
  const [userName, setUserName] = useState("");
  const [actions, setActions] = useState<RecentAction[]>([]);

  useEffect(() => {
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
    setUserName(s.user.name || s.user.email || "");
    const recent = listRecentConnectorSlugs(uid, 8);
    const rows: RecentAction[] = [];
    for (const slug of recent) {
      const thread = loadConnectorThread(uid, slug);
      const last = [...(thread.messages || [])]
        .reverse()
        .find((m) => m.content?.trim());
      rows.push({
        slug,
        name: friendlyName(slug),
        preview: (last?.content || "Opened chat").replace(/\s+/g, " ").slice(0, 120),
        updatedAt: thread.updatedAt || "",
      });
    }
    setActions(rows);
    setIsNew(rows.length === 0);
    setReady(true);
  }, [router]);

  const featured = useMemo(
    () =>
      LAUNCH_INTEGRATIONS.filter((i) =>
        ["gmail", "slack", "notion", "github", "googlecalendar"].includes(
          normalizeLaunchSlug(i.slug)
        )
      ).slice(0, 5),
    []
  );

  if (!ready) {
    return (
      <AppShell>
        <div className="flex h-full items-center justify-center text-sm text-zinc-500">
          Loading desk…
        </div>
      </AppShell>
    );
  }

  const firstName = userName ? userName.split(" ")[0] : "";

  return (
    <AppShell>
      <div className="relative flex h-full min-h-0 flex-col overflow-y-auto">
        {/* Decorative 3D only in the lower half — never under the title */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%] overflow-hidden opacity-60"
          aria-hidden
        >
          <div
            className="absolute left-1/2 top-6 h-[300px] w-[300px] -translate-x-1/2 sm:h-[360px] sm:w-[360px]"
            style={{ perspective: "900px" }}
          >
            <div
              className="absolute inset-0 rounded-[2rem] border border-indigo-500/15 bg-gradient-to-br from-indigo-500/10 via-violet-500/8 to-fuchsia-500/8"
              style={{
                transform: "rotateX(62deg) rotateZ(-16deg)",
                transformStyle: "preserve-3d",
              }}
            />
            <div
              className="absolute left-[14%] top-[12%] h-16 w-28 rounded-2xl border border-white/10 bg-zinc-900/40"
              style={{ transform: "rotateX(62deg) rotateZ(-16deg) translateZ(24px)" }}
            />
            <div
              className="absolute right-[16%] top-[26%] h-12 w-12 rounded-full border border-indigo-400/20 bg-indigo-500/15"
              style={{ transform: "rotateX(62deg) rotateZ(-16deg) translateZ(36px)" }}
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-white via-white/85 to-transparent dark:from-zinc-950 dark:via-zinc-950/90" />
        </div>

        <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-5 pb-16 pt-8 sm:pt-12">
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-950 sm:p-8">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-400">
              Nexa Desk
            </p>
            <h1 className="mt-2 text-balance text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 sm:text-3xl">
              {isNew
                ? `Welcome${firstName ? `, ${firstName}` : ""}`
                : `Welcome back${firstName ? `, ${firstName}` : ""}`}
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              {isNew
                ? "Pick an app chat from the sidebar. Connect inside the chat, then ask for the work you need."
                : "Your recent app chats are below. Open one to continue, or start another from the sidebar."}
            </p>
          </div>

          {isNew ? (
            <div className="rounded-2xl border border-dashed border-indigo-200 bg-indigo-50 p-5 dark:border-indigo-900 dark:bg-indigo-950/50">
              <p className="text-sm font-medium text-indigo-900 dark:text-indigo-100">
                First steps
              </p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-indigo-900/85 dark:text-indigo-100/85">
                <li>Open Gmail, Slack, or another app from the left sidebar.</li>
                <li>Connect that app inside its chat.</li>
                <li>Tell Nexa what to do in that app.</li>
              </ol>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
              <div className="border-b border-zinc-100 px-4 py-3 text-xs font-medium uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
                Recent activity
              </div>
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {actions.map((a) => (
                  <li key={a.slug}>
                    <Link
                      href={`/chat/${a.slug}`}
                      className="flex items-start gap-3 px-4 py-3 transition hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-xs font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                        {a.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-50">
                          {a.name}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-zinc-500">
                          {a.preview}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {featured.map((i) => (
              <Link
                key={i.slug}
                href={`/chat/${normalizeLaunchSlug(i.slug)}`}
                className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-sm hover:border-indigo-300 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                {i.name}
              </Link>
            ))}
          </div>

          <div>
            <Link
              href="/chat"
              className="inline-flex rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500"
            >
              {isNew ? "Browse app chats" : "Continue in chats"}
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
