"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { loadOperatorState } from "@/lib/operatorStore";
import { NexaLogo } from "@/components/NexaLogo";

const SHOWCASE_APPS: { name: string; logo: string; domain: string }[] = [
  { name: "Instagram", logo: "https://www.google.com/s2/favicons?domain=instagram.com&sz=128", domain: "instagram.com" },
  { name: "X", logo: "https://www.google.com/s2/favicons?domain=x.com&sz=128", domain: "x.com" },
  { name: "GitHub", logo: "https://www.google.com/s2/favicons?domain=github.com&sz=128", domain: "github.com" },
  { name: "Gmail", logo: "https://www.google.com/s2/favicons?domain=gmail.com&sz=128", domain: "gmail.com" },
  { name: "Outlook", logo: "https://www.google.com/s2/favicons?domain=outlook.live.com&sz=128", domain: "outlook.live.com" },
  { name: "LinkedIn", logo: "https://www.google.com/s2/favicons?domain=linkedin.com&sz=128", domain: "linkedin.com" },
  { name: "Slack", logo: "https://www.google.com/s2/favicons?domain=slack.com&sz=128", domain: "slack.com" },
  { name: "Notion", logo: "https://www.google.com/s2/favicons?domain=notion.so&sz=128", domain: "notion.so" },
  { name: "Discord", logo: "https://www.google.com/s2/favicons?domain=discord.com&sz=128", domain: "discord.com" },
  { name: "Shopify", logo: "https://www.google.com/s2/favicons?domain=shopify.com&sz=128", domain: "shopify.com" },
];

function AppLogoCard({ name, logo }: { name: string; logo: string }) {
  return (
    <div className="group flex flex-col items-center justify-center gap-3 rounded-2xl border border-zinc-200/80 bg-white px-4 py-6 shadow-sm transition hover:-translate-y-1 hover:shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-50 ring-1 ring-zinc-100 dark:bg-zinc-800 dark:ring-zinc-700 sm:h-16 sm:w-16">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} alt={`${name} logo`} width={36} height={36} className="h-8 w-8 object-contain sm:h-9 sm:w-9" loading="lazy" />
      </div>
      <span className="text-center text-sm font-semibold text-zinc-800 dark:text-zinc-100">{name}</span>
    </div>
  );
}

export default function LandingPage() {
  const router = useRouter();
  useEffect(() => {
    const state = loadOperatorState();
    if (state.user?.onboardingCompleted) router.replace("/home");
  }, [router]);

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5">
        <NexaLogo size={28} href="/" />
        <div className="flex items-center gap-3 text-sm">
          <Link href="/blog" className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">Blog</Link>
          <Link href="/login" className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">Sign in</Link>
          <Link href="/signup" className="rounded-xl bg-indigo-600 px-3.5 py-2 text-white shadow-sm hover:bg-indigo-500">Get started</Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-6 md:pt-10">
        <section className="mx-auto max-w-3xl space-y-6 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-white px-3 py-1 text-xs font-medium text-indigo-700 dark:border-indigo-900 dark:bg-zinc-900 dark:text-indigo-300">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
            App chats · real work
          </div>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight md:text-5xl">
            Nexa — one private chat per app, real work with approvals
          </h1>
          <p className="mx-auto max-w-xl text-base text-zinc-600 dark:text-zinc-400 md:text-lg">
            Connect Gmail, Slack, Notion, and more — each in its own chat. Ask for real work.
            Writes need your approval. Nothing mixes across apps.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/signup" className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-medium text-white shadow-md hover:bg-indigo-500">
              Start free — open your desk
            </Link>
            <Link href="/plans" className="rounded-xl border border-zinc-200 bg-white px-5 py-3 text-sm font-medium text-zinc-800 hover:border-indigo-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
              See plans
            </Link>
          </div>
        </section>

        <section className="mt-16">
          <div className="mb-6 text-center">
            <h2 className="text-xl font-semibold">Connect your stack</h2>
            <p className="mt-2 text-sm text-zinc-500">
              Real logos. Real apps. Free includes up to five connection slots — each chat stays isolated.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
            {SHOWCASE_APPS.map((app) => (
              <AppLogoCard key={app.name} name={app.name} logo={app.logo} />
            ))}
          </div>
        </section>

        <section className="mt-16 grid gap-4 md:grid-cols-3">
          {[
            { title: "Connect in-chat", body: "Open an app chat, connect there — no separate connections page." },
            { title: "Ask for work", body: "List, draft, or update. Writes go through review before they run." },
            { title: "Stay isolated", body: "Gmail never mixes with Slack. Every connector has its own thread." },
          ].map((c) => (
            <div key={c.title} className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <h3 className="font-semibold text-zinc-900 dark:text-zinc-50">{c.title}</h3>
              <p className="mt-2 text-sm text-zinc-500">{c.body}</p>
            </div>
          ))}
        </section>

        <section className="mt-16">
          <h2 className="text-center text-xl font-semibold">What each plan offers</h2>
          <div className="mx-auto mt-6 grid max-w-3xl gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
              <h3 className="text-lg font-semibold">Free</h3>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                Private chats per app · 5 connections · 60 messages every 6 hours · approvals on writes · work history.
              </p>
            </div>
            <div className="rounded-2xl border border-indigo-300 bg-indigo-50/50 p-6 dark:border-indigo-800 dark:bg-indigo-950/30">
              <h3 className="text-lg font-semibold">Pro</h3>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                Unlimited connections · 250 messages every 3 hours · priority execution · advanced workflows.
              </p>
            </div>
          </div>
          <div className="mt-4 text-center">
            <Link href="/plans" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
              Compare Free and Pro →
            </Link>
          </div>
        </section>

        <section className="mt-16 text-center">
          <p className="text-sm text-zinc-500">
            Read the <Link href="/blog" className="font-medium text-indigo-600">blog</Link> for product updates —
            how app chats, isolation, and approvals work on Nexa.
          </p>
        </section>
      </main>

      <footer className="border-t border-zinc-200 py-8 dark:border-zinc-800">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 text-sm text-zinc-500">
          <span>Nexa — app chats & AI team platform</span>
          <nav className="flex gap-4">
            <Link href="/blog">Blog</Link>
            <Link href="/plans">Plans</Link>
            <Link href="/signup">Sign up</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
