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
import {
  classifyActionKind,
  loadApprovalMode,
  type ApprovalMode,
} from "@/lib/nexa/actionPreferences";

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
  const [connectionStatus, setConnectionStatus] = useState<"loading" | "ready">("loading");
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
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>("ask");
  const [pendingWrite, setPendingWrite] = useState<{
    taskId: string;
    steps: { title?: string; requiresApproval?: boolean; toolSlug?: string; toolkit?: string }[];
  } | null>(null);
  const [approving, setApproving] = useState(false);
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
    setApprovalMode(loadApprovalMode());
    try {
      if (sessionStorage.getItem(`nexa_conn_${slug}`) === "1") {
        setIsConnected(true);
      }
    } catch {
      /* ignore */
    }
    setReady(true);
  }, [router, slug]);

  const refreshConnection = useCallback(async () => {
    if (!userId) return;
    try {
      const cached = sessionStorage.getItem(`nexa_conn_${slug}`);
      if (cached === "1") setIsConnected(true);
    } catch {
      /* ignore */
    }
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
      try {
        sessionStorage.setItem(`nexa_conn_${slug}`, connected ? "1" : "0");
      } catch {
        /* ignore */
      }
    } catch {
      /* keep prior state on network blip */
    } finally {
      setConnectionStatus("ready");
    }
  }, [userId, slug]);

  useEffect(() => {
    setConnectionStatus("loading");
    const s = loadOperatorState();
    const uidVal = s.user?.id || userId || "";
    if (uidVal && slug) {
      setMessages(loadConnectorThread(uidVal, slug).messages);
    }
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
        setIsConnected(true);
        try {
          sessionStorage.setItem(`nexa_conn_${slug}`, "1");
        } catch {
          /* ignore */
        }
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
      setError("Paste an access key to continue.");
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
        setIsConnected(true);
        try {
          sessionStorage.setItem(`nexa_conn_${slug}`, "1");
        } catch {
          /* ignore */
        }
        setConnBanner(`${name} connected.`);
        await refreshConnection();
      } else {
        setError(String(data.error || "Access key was not accepted."));
      }
    } catch {
      setError("Could not connect with that access key.");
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
        try {
          sessionStorage.setItem(`nexa_conn_${slug}`, "0");
        } catch {
          /* ignore */
        }
        setConnBanner(`${name} disconnected. You can still view past messages.`);
      } else {
        setError(String(data.error || "Could not disconnect."));
      }
    } catch {
      setError("Could not disconnect. Please try again.");
    } finally {
      setDisconnecting(false);
    }
  }, [accountId, disconnecting, name, slug]);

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

  const approvePendingWrite = async () => {
    if (!pendingWrite?.taskId || approving) return;
    setApproving(true);
    setError("");
    try {
      const headers = await authHeaders({ "Content-Type": "application/json" });
      const lines: string[] = [];
      for (let i = 0; i < pendingWrite.steps.length; i++) {
        const step = pendingWrite.steps[i];
        if (step.requiresApproval) {
          const ap = await fetch("/api/nexa/approve-step", {
            method: "POST",
            headers,
            body: JSON.stringify({ taskId: pendingWrite.taskId, stepIndex: i }),
          });
          const apData = await ap.json().catch(() => ({}));
          if (!apData.ok) {
            setError(String(apData.error || "Could not approve."));
            setApproving(false);
            return;
          }
        }
        if (step.toolSlug) {
          const ex = await fetch("/api/nexa/execute-step", {
            method: "POST",
            headers,
            body: JSON.stringify({
              taskId: pendingWrite.taskId,
              stepIndex: i,
              toolSlug: step.toolSlug,
              toolkit: step.toolkit || slug,
            }),
          });
          const exData = await ex.json().catch(() => ({}));
          lines.push(
            String(
              exData.summary ||
                exData.message ||
                exData.error ||
                (exData.ok ? `Done: ${step.title || step.toolSlug}` : "Step failed")
            )
          );
          if (!exData.ok) break;
        }
      }
      const content = lines.join("\n\n") || "Action completed.";
      const msg: ConnectorChatMessage = {
        id: uid(),
        role: "assistant",
        content,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => {
        const next = [...prev, msg];
        persist(next);
        return next;
      });
      setPendingWrite(null);
      setNeedsActivityReview(false);
    } catch {
      setError("Could not run the approved action.");
    } finally {
      setApproving(false);
    }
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
      const actionKind = classifyActionKind(message);
      setPendingWrite(null);
      let reply = "";
      const res = await fetch("/api/nexa/connector-turn", {
        method: "POST",
        headers,
        body: JSON.stringify({
          message,
          history,
          systemHint,
          connectorSlug: slug,
          toolkit: slug,
          actionKind,
          approvalMode,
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
      } else if (data.ok && data.needsApproval && data.taskId) {
        reply = String(data.message || "Plan ready — approve to run.");
        setPendingWrite({
          taskId: String(data.taskId),
          steps: Array.isArray(data.plan?.steps) ? data.plan.steps : [],
        });
        setNeedsActivityReview(true);
      } else {
        reply =
          (data.ok && data.message) ||
          data.error ||
          "I could not complete that reply. Try again.";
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
              {connectionStatus === "loading"
                ? "Checking connection…"
                : isConnected
                  ? `Connected · ${
                      approvalMode === "auto_all"
                        ? "auto writes on"
                        : approvalMode === "auto_safe"
                          ? "auto reads"
                          : "approve writes"
                    }`
                  : messages.length
                    ? "Disconnected · history kept"
                    : "Not connected"}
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
                disabled={connecting || connectionStatus === "loading"}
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

        {!isConnected && connectionStatus === "ready" && messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
            <div className="text-4xl">🔒</div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Connect {name} to start this chat
            </h2>
            <p className="max-w-md text-sm text-zinc-500">
              Connect here. After disconnect you can still read past messages.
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
              {messages.length === 0 && connectionStatus === "loading" && (
                <p className="text-center text-sm text-zinc-500">Loading…</p>
              )}
              {messages.length === 0 && isConnected && (
                <div className="rounded-xl border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700">
                  <p className="font-medium text-zinc-800 dark:text-zinc-200">
                    Chat with {name}
                  </p>
                  <p className="mt-1">
                    Read live data, draft text, or write with your approval mode.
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
              {pendingWrite && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm dark:border-indigo-900 dark:bg-indigo-950/40">
                  <p className="font-medium text-indigo-900 dark:text-indigo-100">
                    Write ready — approve to run
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={approving}
                      onClick={() => void approvePendingWrite()}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                    >
                      {approving ? "Running…" : "Approve & run"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingWrite(null);
                        setNeedsActivityReview(false);
                      }}
                      className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs dark:border-indigo-800"
                    >
                      Dismiss
                    </button>
                    <Link
                      href="/activity"
                      className="rounded-lg px-3 py-1.5 text-xs font-medium text-indigo-700 underline"
                    >
                      Activity
                    </Link>
                  </div>
                </div>
              )}
              {sending && (
                <div className="flex justify-start">
                  <ThinkingOrb />
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {!isConnected && connectionStatus === "ready" && messages.length > 0 && (
              <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
                Disconnected — you can read past messages.{" "}
                <button
                  type="button"
                  onClick={() => void connectThisApp()}
                  className="font-semibold underline"
                >
                  Reconnect to send
                </button>
              </div>
            )}

            {error && (
              <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </div>
            )}

            <form
              onSubmit={(e) => void send(e)}
              className="border-t border-zinc-200 p-3 dark:border-zinc-800"
            >
              {attachments.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1">
                  {attachments.map((a) => (
                    <span
                      key={a.name + a.size}
                      className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                    >
                      {a.name}
                    </span>
                  ))}
                </div>
              )}
              <div className="flex items-end gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  className="hidden"
                  multiple
                  accept="image/*,.pdf,.txt,.csv,.json,.md"
                  onChange={(e) => void onPickFiles(e.target.files)}
                />
                <button
                  type="button"
                  disabled={!isConnected}
                  onClick={() => fileRef.current?.click()}
                  className="rounded-lg border border-zinc-200 px-2 py-2 text-xs disabled:opacity-40 dark:border-zinc-700"
                >
                  File
                </button>
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  rows={1}
                  disabled={!isConnected}
                  placeholder={
                    isConnected
                      ? `Message ${name}…`
                      : connectionStatus === "loading"
                        ? "Checking connection…"
                        : `Connect ${name} to send…`
                  }
                  className="min-h-[40px] flex-1 resize-none rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:disabled:bg-zinc-900"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <button
                  type="submit"
                  disabled={
                    !isConnected || sending || (!input.trim() && !attachments.length)
                  }
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </form>
          </>
        )}

        {apiKeyModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:bg-zinc-900">
              <h3 className="text-sm font-semibold">Connect {name}</h3>
              <p className="mt-1 text-xs text-zinc-500">Paste your access key for this app.</p>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                className="mt-3 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                placeholder="Access key"
              />
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setApiKeyModal(false)}
                  className="rounded-lg px-3 py-1.5 text-xs text-zinc-600"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={apiKeySubmitting}
                  onClick={() => void submitApiKey()}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                >
                  {apiKeySubmitting ? "…" : "Connect"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
