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
import { ThinkingOrb } from "@/components/ThinkingOrb";
import { loadOperatorState } from "@/lib/operatorStore";
import { authHeaders } from "@/lib/authHeaders";
import {
  getLaunchIntegration,
  normalizeLaunchSlug,
} from "@/lib/composio/launchIntegrations";
import {
  loadConnectorThread,
  saveConnectorThread,
  type ConnectorChatMessage,
} from "@/lib/connectorChatStore";
import { crmConnectorPrompt, isCrmConnector } from "@/lib/nexa/crmConnectors";
import { aiConnectorPrompt, isAiConnector } from "@/lib/nexa/aiConnectors";
import { isSocialConnector, socialConnectorPrompt } from "@/lib/nexa/socialConnectors";
import { developerConnectorPrompt, isDeveloperConnector } from "@/lib/nexa/developerConnectors";
import { isProductivityConnector, productivityConnectorPrompt } from "@/lib/nexa/productivityConnectors";
import { communicationConnectorPrompt, isCommunicationConnector } from "@/lib/nexa/communicationConnectors";
import { isMarketingConnector, marketingConnectorPrompt } from "@/lib/nexa/marketingConnectors";
import { customerSupportConnectorPrompt, isCustomerSupportConnector } from "@/lib/nexa/customerSupportConnectors";
import { ecommerceConnectorPrompt, isEcommerceConnector } from "@/lib/nexa/ecommerceConnectors";
import { dataFormsConnectorPrompt, isDataFormsConnector } from "@/lib/nexa/dataFormsConnectors";

type TempAttachment = {
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
  text?: string;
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
  const [accountId, setAccountId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [apiKeyModal, setApiKeyModal] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [apiKeySubmitting, setApiKeySubmitting] = useState(false);
  const [connBanner, setConnBanner] = useState("");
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
      `Hard isolation rule: never answer, plan, or act for any other app. ` +
      `If the user mentions a different product that is not ${name}, refuse briefly and tell them to open that app's own chat from the sidebar. ` +
      `Do not mix history, tools, or data across connectors. ` +
      `Only use tools and data for ${name}.` +
      (isCrmConnector(slug) ? " " + crmConnectorPrompt(slug) : "") +
      (isAiConnector(slug) ? " " + aiConnectorPrompt(slug) : "") +
      (isSocialConnector(slug) ? " " + socialConnectorPrompt(slug) : "") +
      (isDeveloperConnector(slug) ? " " + developerConnectorPrompt(slug) : "") +
      (isProductivityConnector(slug) ? " " + productivityConnectorPrompt(slug) : "") +
      (isCommunicationConnector(slug) ? " " + communicationConnectorPrompt(slug) : "") +
      (isMarketingConnector(slug) ? " " + marketingConnectorPrompt(slug) : "") +
      (isCustomerSupportConnector(slug) ? " " + customerSupportConnectorPrompt(slug) : "") +
      (isEcommerceConnector(slug) ? " " + ecommerceConnectorPrompt(slug) : "") +
      (isDataFormsConnector(slug) ? " " + dataFormsConnectorPrompt(slug) : "")
    );
  }, [name, slug]);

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
    setMessages(loadConnectorThread(uidVal, slug).messages);
    setReady(true);
  }, [router, slug]);

  const refreshConnection = useCallback(async () => {
    if (!userId) return;
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/composio/connections", {
        cache: "no-store",
        headers,
      });
      const data = await res.json().catch(() => ({}));
      let connected = false;
      let accId: string | null = null;
      for (const a of data.accounts || []) {
        const tk = normalizeLaunchSlug(a.toolkit || a.slug || "");
        const st = String(a.status || "").toUpperCase();
        if (
          tk === slug &&
          /^(ACTIVE|CONNECTED|SUCCESS|ENABLED)$/.test(st) &&
          !a.isDisabled
        ) {
          connected = true;
          accId = String(a.id || a.connectedAccountId || "") || null;
          break;
        }
      }
      setIsConnected(connected);
      setAccountId(accId);
    } catch {
      setIsConnected(false);
      setAccountId(null);
    }
  }, [userId, slug]);

  useEffect(() => {
    if (!userId) return;
    void refreshConnection();
  }, [userId, slug, refreshConnection]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: sending ? "smooth" : "auto" });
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

  const connectThisApp = useCallback(async () => {
    if (!userId || connecting) return;
    setConnecting(true);
    setError("");
    setConnBanner("");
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
      if (data.needsCredentials || data.authScheme === "API_KEY") {
        setApiKeyModal(true);
        setApiKeyInput("");
        return;
      }
      if (data.ok && data.connected) {
        setConnBanner(`${name} connected.`);
        await refreshConnection();
        return;
      }
      setError(String(data.error || "Could not open sign-in for this app."));
    } catch {
      setError("Could not start connection. Please try again.");
    } finally {
      setConnecting(false);
    }
  }, [userId, connecting, slug, name, refreshConnection]);

  const submitApiKey = useCallback(async () => {
    const key = apiKeyInput.trim();
    if (!key) {
      setError("Paste an API key to continue.");
      return;
    }
    setApiKeySubmitting(true);
    setError("");
    try {
      const headers = await authHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/composio/connect", {
        method: "POST",
        headers,
        body: JSON.stringify({ toolkit: slug, apiKey: key }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok || data.connected) {
        setApiKeyModal(false);
        setApiKeyInput("");
        setConnBanner(`${name} connected with your API key.`);
        await refreshConnection();
      } else {
        setError(String(data.error || "API key was not accepted."));
      }
    } catch {
      setError("Could not connect with that API key.");
    } finally {
      setApiKeySubmitting(false);
    }
  }, [apiKeyInput, slug, name, refreshConnection]);

  const disconnectThisApp = useCallback(async () => {
    if (!accountId || disconnecting) return;
    setDisconnecting(true);
    setError("");
    try {
      const headers = await authHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/composio/disconnect", {
        method: "POST",
        headers,
        body: JSON.stringify({ connectedAccountId: accountId }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok) {
        setIsConnected(false);
        setAccountId(null);
        setConnBanner(`${name} disconnected.`);
      } else {
        setError(String(data.error || "Could not disconnect."));
      }
    } catch {
      setError("Could not disconnect. Please try again.");
    } finally {
      setDisconnecting(false);
    }
  }, [accountId, disconnecting, name]);

  const onPickFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const next: TempAttachment[] = [];
    for (const file of Array.from(files).slice(0, 3)) {
      if (file.size > 2.5 * 1024 * 1024) {
        setError("Each attachment must be under 2.5 MB.");
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(file);
      });
      let text: string | undefined;
      if (
        /text\/|json|csv|markdown/i.test(file.type) ||
        /\.(csv|json|txt|md)$/i.test(file.name)
      ) {
        text = await file.text();
        if (text.length > 30000) text = text.slice(0, 30000);
      }
      next.push({
        name: file.name,
        mime: file.type || "application/octet-stream",
        size: file.size,
        dataUrl,
        text,
      });
    }
    setAttachments((prev) => [...prev, ...next].slice(0, 3));
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!isConnected || sending) return;
    const message = input.trim();
    if (!message && !attachments.length) return;
    setSending(true);
    setError("");
    setNeedsActivityReview(false);
    const turnAttachments = attachments;
    const userMsg: ConnectorChatMessage = {
      id: uid(),
      role: "user",
      content: message || "(attachment)",
      createdAt: new Date().toISOString(),
      attachmentNames: turnAttachments.map((a) => a.name),
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput("");
    setAttachments([]);
    persist(nextMessages);

    try {
      const headers = await authHeaders({ "Content-Type": "application/json" });
      const history = nextMessages.slice(-20).map((m) => ({
        role: m.role,
        content: m.content,
      }));
      const writeIntent =
        /\b(send|post|create|update|delete|publish|reply|schedule|invite|upload|remove|archive|compose)\b/i.test(
          message
        );

      let reply = "";
      if (writeIntent) {
        const planRes = await fetch("/api/nexa/plan", {
          method: "POST",
          headers,
          body: JSON.stringify({ toolkit: slug, message, connectorSlug: slug }),
        });
        const planData = await planRes.json().catch(() => ({}));
        if (planData.ok && planData.plan) {
          reply =
            planData.summary ||
            planData.message ||
            "Plan ready. Review and approve before anything runs.";
          if (
            Array.isArray(planData.plan?.steps) &&
            planData.plan.steps.some(
              (step: { requiresApproval?: boolean }) => step.requiresApproval
            )
          ) {
            reply +=
              "\n\nThis action has not run. Review and approve each step in Activity.";
            setNeedsActivityReview(true);
          }
        } else {
          reply = String(
            planData.error || "Could not build a plan for that action."
          );
        }
      } else {
        const res = await fetch("/api/nexa/chat", {
          method: "POST",
          headers,
          body: JSON.stringify({
            message,
            history,
            systemHint,
            connectorSlug: slug,
            images: turnAttachments
              .filter(
                (a) =>
                  a.mime.startsWith("image/") || a.mime === "application/pdf"
              )
              .slice(0, 1)
              .map((a) => a.dataUrl),
            documents: turnAttachments
              .filter((a) => a.text)
              .slice(0, 3)
              .map((a) => ({
                name: a.name,
                mime: a.mime,
                text: a.text,
              })),
            userName: loadOperatorState().user?.name,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (data.limitReached) {
          reply = String(data.message || data.error || "Message limit reached.");
          setError(reply);
        } else {
          reply =
            (data.ok && data.message) ||
            data.error ||
            "I could not complete that reply. Try again.";
        }
      }

      const assistantMsg: ConnectorChatMessage = {
        id: uid(),
        role: "assistant",
        content: String(reply),
        createdAt: new Date().toISOString(),
      };
      const finalMsgs = [...nextMessages, assistantMsg];
      setMessages(finalMsgs);
      persist(finalMsgs);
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
          Opening {name}…
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold text-zinc-900 dark:text-zinc-50">
              {name}
            </h1>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {isConnected ? "Connected · this chat only" : "Not connected"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {isConnected ? (
              <button
                type="button"
                onClick={() => void disconnectThisApp()}
                disabled={disconnecting}
                className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {disconnecting ? "…" : "Disconnect"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void connectThisApp()}
                disabled={connecting}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {connecting ? "Connecting…" : `Connect ${name}`}
              </button>
            )}
          </div>
        </div>

        {connBanner && (
          <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            {connBanner}
          </div>
        )}

        {!isConnected ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
            <div className="text-4xl">🔒</div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Connect {name} to start this chat
            </h2>
            <p className="max-w-md text-sm text-zinc-500">
              This chat is only for {name}. Connect here — no separate Connections page.
            </p>
            <button
              type="button"
              onClick={() => void connectThisApp()}
              disabled={connecting}
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {connecting ? "Connecting…" : `Connect ${name}`}
            </button>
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
                    Ask to list, draft, or review actions for this app only. Writes need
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
                    className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm ${
                      m.role === "user"
                        ? "bg-indigo-600 text-white"
                        : "bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100"
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {needsActivityReview && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm dark:border-indigo-900 dark:bg-indigo-950/40">
                  <Link
                    href="/activity"
                    className="inline-flex rounded-lg border border-indigo-500 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-950"
                  >
                    Review in Activity
                  </Link>
                </div>
              )}
              {sending && <ThinkingOrb label="Thinking" />}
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
                  accept="image/*,application/pdf,.pdf,text/csv,.csv,application/json,.json,text/plain,.txt"
                  multiple
                  className="hidden"
                  onChange={(e) => void onPickFiles(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="shrink-0 rounded-xl border border-zinc-200 px-3 py-2.5 text-sm text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  title="Attach (temporary)"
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

      {apiKeyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
              Connect {name}
            </h3>
            <p className="mt-1 text-sm text-zinc-500">
              This app uses an API key. Paste your key to connect.
            </p>
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="API key"
              className="mt-3 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setApiKeyModal(false);
                  setApiKeyInput("");
                }}
                className="rounded-lg px-3 py-2 text-sm text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={apiKeySubmitting}
                onClick={() => void submitApiKey()}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {apiKeySubmitting ? "Connecting…" : "Connect"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
