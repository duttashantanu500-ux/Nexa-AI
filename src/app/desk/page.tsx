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

  return (
    <AppShell>
      <div className="relative flex h-full min-h-0 flex-col overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden"
          aria-hidden
        >
          <div
            className="absolute left-1/2 top-[18%] h-[420px] w-[420px] -translate-x-1/2"
            style={{ perspective: "900px" }}
          >
            <div
              className="absolute inset-0 rounded-[2rem] border border-indigo-500/20 bg-gradient-to-br from-indigo-500/15 via-violet-500/10 to-fuchsia-500/10 shadow-[0_40px_120px_-20px_rgba(79,70,229,0.45)]"
              style={{
                transform: "rotateX(58deg) rotateZ(-18deg) translateZ(0)",
                transformStyle: "preserve-3d",
              }}
            />
            <div
              className="absolute left-[12%] top-[8%] h-28 w-40 rounded-2xl border border-white/10 bg-zinc-900/80 shadow-xl"
              style={{ transform: "rotateX(58deg) rotateZ(-18deg) translateZ(40px)" }}
            />
            <div
              className="absolute right-[14%] top-[22%] h-20 w-20 rounded-full border border-indigo-400/30 bg-indigo-500/20 blur-[1px]"
              style={{ transform: "rotateX(58deg) rotateZ(-18deg) translateZ(60px)" }}
            />
            <div
              className="absolute bottom-[18%] left-[28%] h-3 w-48 rounded-full bg-indigo-400/25 blur-md"
              style={{ transform: "rotateX(58deg) rotateZ(-18deg) translateZ(10px)" }}
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-white/40 to-white dark:via-zinc-950/50 dark:to-zinc-950" />
        </div>

        <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-8 px-6 py-10">
          <div className="text-center">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-indigo-500">
              Nexa Desk
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 sm:text-4xl">
              {isNew
                ? `Welcome${userName ? `, ${userName.split(" ")[0]}` : ""}`
                : `Welcome back${userName ? `, ${userName.split(" ")[0]}` : ""}`}
            </h1>
            <p className="mx-auto mt-3 max-w-lg text-sm text-zinc-500 dark:text-zinc-400">
              {isNew
                ? "Each app has its own private chat. Open one from the sidebar, connect inside that chat, then ask it to work."
                : "Pick up where you left off. Every connector chat stays isolated — Gmail never mixes with Slack."}
            </p>
          </div>

          {isNew ? (
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                {
                  step: "1",
                  title: "Open an app chat",
                  body: "Use the sidebar. One chat per connector.",
                },
                {
                  step: "2",
                  title: "Connect in-chat",
                  body: "Connect or disconnect from that chat only.",
                },
                {
                  step: "3",
                  title: "Ask for real work",
                  body: "Reads run fast. Writes need your approval.",
                },
              ].map((card) => (
                <div
                  key={card.step}
                  className="rounded-2xl border border-zinc-200/80 bg-white/80 p-4 shadow-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/70"
                >
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                    {card.step}
                  </div>
                  <h2 className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    {card.title}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                    {card.body}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-zinc-200/80 bg-white/80 p-4 shadow-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/70">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Previous actions
                </h2>
                <Link
                  href="/chat"
                  className="text-xs font-medium text-indigo-600 hover:text-indigo-500"
                >
                  All chats
                </Link>
              </div>
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {actions.map((a) => (
                  <li key={a.slug}>
                    <Link
                      href={`/chat/${a.slug}`}
                      className="flex items-start gap-3 py-3 transition hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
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

          <div className="flex flex-wrap items-center justify-center gap-2">
            {featured.map((i) => (
              <Link
                key={i.slug}
                href={`/chat/${normalizeLaunchSlug(i.slug)}`}
                className="rounded-full border border-zinc-200 bg-white/90 px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-sm hover:border-indigo-300 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                {i.name}
              </Link>
            ))}
          </div>

          <div className="flex justify-center">
            <Link
              href="/chat"
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500"
            >
              {isNew ? "Start with an app chat" : "Continue in chats"}
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
