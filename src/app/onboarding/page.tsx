"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { loadOperatorState, setUser } from "@/lib/operatorStore";
import { syncProfileToCloud } from "@/lib/auth";
import { persistUserProfile } from "@/lib/sessionUser";
import { authHeaders } from "@/lib/authHeaders";
import { normalizeLaunchSlug } from "@/lib/composio/launchIntegrations";

type Step = "profile" | "connect" | "chat";

const STARTER_APPS = [
  { slug: "gmail", name: "Gmail" },
  { slug: "slack", name: "Slack" },
  { slug: "notion", name: "Notion" },
  { slug: "github", name: "GitHub" },
  { slug: "googlecalendar", name: "Google Calendar" },
];

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("profile");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState<string | null>(null);
  const [connectedSlug, setConnectedSlug] = useState("");
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const s = loadOperatorState();
    if (!s.user) {
      router.replace("/signup");
      return;
    }
    if (s.user.onboardingCompleted) {
      router.replace("/desk");
      return;
    }
    if (s.user.name) setName(s.user.name);
  }, [router]);

  const markProfile = () => {
    setError("");
    const n = name.trim() || "there";
    const s = loadOperatorState();
    if (!s.user) return;
    const next = { ...s.user, name: n };
    setUser(next);
    persistUserProfile(next);
    void syncProfileToCloud(next);
    setStep("connect");
  };

  const refreshConnected = useCallback(async () => {
    setChecking(true);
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
            setConnectedSlug(slug);
            setChecking(false);
            return slug;
          }
        }
      }
    } catch {
      /* ignore */
    }
    setChecking(false);
    return "";
  }, []);

  useEffect(() => {
    if (step === "connect") void refreshConnected();
  }, [step, refreshConnected]);

  const connectApp = async (slug: string) => {
    setConnecting(slug);
    setError("");
    try {
      const headers = await authHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/composio/connect", {
        method: "POST",
        headers,
        body: JSON.stringify({ toolkit: slug }),
      });
      const data = await res.json().catch(() => ({}));
      const redirectUrl = data.redirectUrl || data.redirect_url;
      if (redirectUrl && typeof redirectUrl === "string") {
        window.location.assign(String(redirectUrl));
        return;
      }
      if (data.ok && data.connected) {
        setConnectedSlug(slug);
        setStep("chat");
        return;
      }
      setError(String(data.error || "Could not open sign-in for this app."));
    } catch {
      setError("Could not start connection. Try again.");
    } finally {
      setConnecting(null);
    }
  };

  const goChat = () => {
    if (!connectedSlug) {
      setError("Connect one app first — then open its chat.");
      return;
    }
    const s = loadOperatorState();
    if (!s.user) return;
    const next = {
      ...s.user,
      onboardingCompleted: true,
      plan: (s.user.plan || "free") as "free" | "pro",
    };
    setUser(next);
    persistUserProfile(next);
    void syncProfileToCloud(next);
    router.replace(`/chat/${connectedSlug}`);
  };

  const skipToConnect = () => {
    markProfile();
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-10 dark:bg-zinc-950">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-center gap-1.5">
          {(["profile", "connect", "chat"] as Step[]).map((s, i) => {
            const order: Step[] = ["profile", "connect", "chat"];
            const activeIdx = order.indexOf(step);
            return (
              <div
                key={s}
                className={`h-1.5 rounded-full transition-all ${
                  i === activeIdx
                    ? "w-8 bg-indigo-600"
                    : i < activeIdx
                      ? "w-4 bg-indigo-400"
                      : "w-4 bg-zinc-200 dark:bg-zinc-700"
                }`}
              />
            );
          })}
        </div>

        {step === "profile" && (
          <>
            <div className="text-center">
              <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
                Welcome to Nexa
              </h1>
              <p className="mt-2 text-sm text-zinc-500">
                One private chat per app. Connect, then ask for real work.
              </p>
            </div>
            <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  placeholder="Your name"
                  autoFocus
                />
              </div>
              {error && <p className="text-sm text-red-500">{error}</p>}
              <button
                type="button"
                onClick={markProfile}
                className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
              >
                Continue
              </button>
              <button
                type="button"
                onClick={skipToConnect}
                className="w-full py-2 text-sm text-zinc-500 hover:text-indigo-600"
              >
                Skip name — go to connect
              </button>
            </div>
          </>
        )}

        {step === "connect" && (
          <>
            <div className="text-center">
              <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
                Connect one app
              </h1>
              <p className="mt-2 text-sm text-zinc-500">
                Required: link at least one app. You can skip extra goals — not this step.
              </p>
            </div>
            <div className="space-y-2">
              {STARTER_APPS.map((app) => (
                <button
                  key={app.slug}
                  type="button"
                  disabled={Boolean(connecting)}
                  onClick={() => void connectApp(app.slug)}
                  className="flex w-full items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-3 text-left text-sm hover:border-indigo-300 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <span className="font-medium text-zinc-900 dark:text-zinc-50">
                    {app.name}
                  </span>
                  <span className="text-xs text-indigo-600">
                    {connecting === app.slug ? "Opening…" : "Connect"}
                  </span>
                </button>
              ))}
            </div>
            {connectedSlug && (
              <button
                type="button"
                onClick={() => setStep("chat")}
                className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
              >
                Continue with {connectedSlug}
              </button>
            )}
            <button
              type="button"
              disabled={checking}
              onClick={() => void refreshConnected().then((s) => s && setStep("chat"))}
              className="w-full py-2 text-sm text-zinc-500 hover:text-indigo-600"
            >
              {checking ? "Checking…" : "I already connected — refresh"}
            </button>
            {error && <p className="text-center text-sm text-red-500">{error}</p>}
          </>
        )}

        {step === "chat" && (
          <>
            <div className="text-center">
              <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
                Open your first app chat
              </h1>
              <p className="mt-2 text-sm text-zinc-500">
                Required: send a first request in your connected app chat — list, draft, or plan work.
              </p>
            </div>
            <div className="rounded-xl border border-indigo-200 bg-white p-5 dark:border-indigo-900 dark:bg-zinc-900">
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                You'll land in the <strong>{connectedSlug || "app"}</strong> chat.
                Try: "List my recent items" or "Draft a short update."
              </p>
            </div>
            <button
              type="button"
              onClick={goChat}
              className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Open chat & finish setup
            </button>
            {error && <p className="text-center text-sm text-red-500">{error}</p>}
          </>
        )}
      </div>
    </div>
  );
}
