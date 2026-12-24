"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppShell } from "@/components/AppShell";
import { loadOperatorState } from "@/lib/operatorStore";
import { authHeaders } from "@/lib/authHeaders";
import {
  LAUNCH_INTEGRATIONS,
  getLaunchIntegration,
  normalizeLaunchSlug,
} from "@/lib/composio/launchIntegrations";
import {
  loadConnectorThread,
  saveConnectorThread,
  type ConnectorChatMessage,
} from "@/lib/connectorChatStore";

type TempAttachment = {
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
};

function uid() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export default function ConnectorChatPage() {
  const params = useParams();
  const router = useRouter();
  const slug = normalizeLaunchSlug(String(params?.slug || ""));
  const meta = getLaunchIntegration(slug);
  const name = meta?.name || slug;

  const [userId, setUserId] = useState("");
  const [ready, setReady] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [messages, setMessages] = useState<ConnectorChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [attachments, setAttachments] = useState<TempAttachment[]>([]);
  const [error, setError] = useState("");
  const [needsActivityReview, setNeedsActivityReview] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const systemHint = useMemo(() => {
    return (
      `You are the Nexa assistant for the "${name}" app connection only. ` +
      `Help the user with tasks related to ${name}. ` +
      `Do not claim actions were executed unless a real tool run happened. ` +
      `Prefer clear steps: draft → review → approve → run for writes. ` +
      `If the user asks about other apps, suggest switching to that app chat.`
    );
  }, [name]);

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
    const uidVal = s.user.id || "";
    setUserId(uidVal);
    const thread = loadConnectorThread(uidVal, slug);
    setMessages(thread.messages);
    setReady(true);
  }, [router, slug]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const headers = await authHeaders();
        const res = await fetch("/api/composio/connections", {
          cache: "no-store",
          headers,
        });
        const data = await res.json().catch(() => ({}));
        let connected = false;
        for (const a of data.accounts || []) {
          const tk = normalizeLaunchSlug(a.toolkit || a.slug || "");
          const st = String(a.status || "").toUpperCase();
          if (
            tk === slug &&
            /^(ACTIVE|CONNECTED|SUCCESS|ENABLED)$/.test(st) &&
            !a.isDisabled
          ) {
            connected = true;
            break;
          }
        }
        if (!cancelled) setIsConnected(connected);
      } catch {
        if (!cancelled) setIsConnected(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, slug]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const persist = useCallback(
    (next: ConnectorChatMessage[]) => {
      if (!userId || !slug) return;
      saveConnectorThread(userId, {
        slug,
        messages: next,
        updatedAt: new Date().toISOString(),
      });
    },
    [userId, slug]
  );

  const onPickFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const next: TempAttachment[] = [];
    for (const file of Array.from(files).slice(0, 3)) {
      const isOk =
        file.type.startsWith("image/") ||
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf");
      if (!isOk) {
        setError("Only images and PDFs can be attached (temporary).");
        continue;
      }
      if (file.size > 4 * 1024 * 1024) {
        setError("Each file must be under 4 MB.");
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(file);
      });
      next.push({
        name: file.name,
        mime: file.type || "application/octet-stream",
        size: file.size,
        dataUrl,
      });
    }
    setAttachments((prev) => [...prev, ...next].slice(0, 3));
    if (fileRef.current) fileRef.current.value = "";
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!isConnected) return;
    const text = input.trim();
    if ((!text && !attachments.length) || sending) return;

    setError("");
    setSending(true);
    const attNames = attachments.map((a) => a.name);
    const userMsg: ConnectorChatMessage = {
      id: uid(),
      role: "user",
      content: text || `(attached: ${attNames.join(", ")})`,
      createdAt: new Date().toISOString(),
      attachmentNames: attNames.length ? attNames : undefined,
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    persist(nextMessages);
    setInput("");
    const turnAttachments = attachments;
    setAttachments([]);

    try {
      const headers = await authHeaders({ "Content-Type": "application/json" });
      const history = nextMessages.slice(-12).map((m) => ({
        role: m.role,
        content: m.content,
      }));
      let message = text;
      if (turnAttachments.length) {
        message =
          (text ? text + "\n\n" : "") +
          `[Temporary attachments for this message only: ${turnAttachments
            .map((a) => `${a.name} (${a.mime})`)
            .join(", ")}. Do not assume long-term storage.]`;
      }

      const writeIntent =
        /\\b(send|post|create|update|delete|publish|reply|schedule|invite|upload|remove|archive|compose)\\b/i.test(message);
      const readIntent =
        /\\b(check|list|show|get|fetch|read|search|find|review|scan|summarize)\\b/i.test(message);

      let reply = "";
      if (writeIntent) {
        const res = await fetch("/api/nexa/plan", {
          method: "POST",
          headers,
          body: JSON.stringify({ message, connectorSlug: slug }),
        });
        const data = await res.json().catch(() => ({}));
        reply = (data.ok && data.message) || data.error || "I could not prepare that action.";
        if (data.ok && data.taskId && Array.isArray(data.plan?.steps) &&
            data.plan.steps.some((step: { requiresApproval?: boolean }) => step.requiresApproval)) {
          reply += "\\n\\nThis action has not run. Review and approve it in Activity.";
          setNeedsActivityReview(true);
        }
      } else if (readIntent) {
        const res = await fetch("/api/nexa/read-app", {
          method: "POST",
          headers,
          body: JSON.stringify({ toolkit: slug, message }),
        });
        const data = await res.json().catch(() => ({}));
        reply = (data.ok && (data.formatted || data.summary)) ||
          data.error || "I could not read that app. Try a more specific request.";
      } else {
        const res = await fetch("/api/nexa/chat", {
          method: "POST",
          headers,
          body: JSON.stringify({
            message,
            history,
            systemHint,
            connectorSlug: slug,
            userName: loadOperatorState().user?.name,
          }),
        });
        const data = await res.json().catch(() => ({}));
        reply = (data.ok && data.message) || data.error ||
          "I could not complete that reply. Try again.";
      }
      const assistantMsg: ConnectorChatMessage = {
        id: uid(),
        role: "assistant",
        content: String(reply),
        createdAt: new Date().toISOString(),
      };
      const withReply = [...nextMessages, assistantMsg];
      setMessages(withReply);
      persist(withReply);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSending(false);
    }
  };

  if (!ready) {
    return (
      <AppShell>
        <div className="flex h-full items-center justify-center text-sm text-zinc-500">
          Loading chat…
        </div>
      </AppShell>
    );
  }

  if (
    !slug ||
    !LAUNCH_INTEGRATIONS.some(
      (i) =>
        normalizeLaunchSlug(i.slug) === slug ||
        (i.aliases || []).some((a) => normalizeLaunchSlug(a) === slug)
    )
  ) {
    return (
      <AppShell>
        <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
          <p className="text-sm text-zinc-600 dark:text-zinc-300">Unknown app chat.</p>
          <Link href="/chat" className="text-sm text-indigo-600 hover:underline">
            Back to chats
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold text-zinc-900 dark:text-zinc-50">
              {name}
            </h1>
            <p className="text-xs text-zinc-500">
              {isConnected ? (
                <span className="text-emerald-600 dark:text-emerald-400">Connected</span>
              ) : (
                <span>Not connected · chat locked</span>
              )}
              {meta?.category ? ` · ${meta.category}` : ""}
            </p>
          </div>
          {!isConnected && (
            <Link
              href="/connections"
              className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              Connect {name}
            </Link>
          )}
        </div>

        {!isConnected ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
            <div className="text-4xl">🔒</div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Connect {name} to start this chat
            </h2>
            <p className="max-w-md text-sm text-zinc-500">
              Each app has its own chat. Connect {name} first, then you can message here.
            </p>
            <Link
              href="/connections"
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Open Connections
            </Link>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {messages.length === 0 && (
                <div className="rounded-xl border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700">
                  <p className="font-medium text-zinc-800 dark:text-zinc-200">
                    Chat with {name}
                  </p>
                  <p className="mt-1">
                    Ask to list, draft, or review actions for this app. Writes still need
                    approval before they run.
                  </p>
                </div>
              )}
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      m.role === "user"
                        ? "bg-indigo-600 text-white"
                        : "bg-white text-zinc-800 shadow-sm ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-700"
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{m.content}</div>
                    {m.attachmentNames?.length ? (
                      <p
                        className={`mt-1 text-[11px] ${
                          m.role === "user" ? "text-indigo-100" : "text-zinc-400"
                        }`}
                      >
                        📎 {m.attachmentNames.join(", ")}
                      </p>
                    ) : null}
                  </div>
                </div>
              ))}
              {needsActivityReview && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm dark:border-indigo-900 dark:bg-indigo-950/40">
                  <p className="text-zinc-700 dark:text-zinc-200">
                    Your {name} action is waiting for review. Nothing has been sent or changed yet.
                  </p>
                  <Link
                    href="/activity"
                    className="mt-2 inline-flex rounded-lg border border-indigo-500 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-950"
                  >
                    Review in Activity
                  </Link>
                </div>
              )}
              {sending && <div className="text-xs text-zinc-400">Thinking…</div>}
              <div ref={bottomRef} />
            </div>

            {error && (
              <div className="px-4 text-xs text-red-600 dark:text-red-400">{error}</div>
            )}

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 px-4 pb-1">
                {attachments.map((a) => (
                  <span
                    key={a.name + a.size}
                    className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    {a.name}
                    <button
                      type="button"
                      className="text-zinc-400 hover:text-zinc-700"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((x) => x !== a))
                      }
                    >
                      ✕
                    </button>
                  </span>
                ))}
                <span className="text-[10px] text-zinc-400">Temporary · not stored</span>
              </div>
            )}

            <form
              onSubmit={(e) => void send(e)}
              className="border-t border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="mx-auto flex max-w-3xl items-end gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => void onPickFiles(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="shrink-0 rounded-xl border border-zinc-200 px-3 py-2.5 text-sm text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  title="Attach image or PDF (temporary)"
                >
                  📎
                </button>
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  rows={1}
                  placeholder={`Message ${name}…`}
                  className="max-h-32 min-h-[42px] flex-1 resize-none rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                />
                <button
                  type="submit"
                  disabled={sending || (!input.trim() && !attachments.length)}
                  className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </AppShell>
  );
}
