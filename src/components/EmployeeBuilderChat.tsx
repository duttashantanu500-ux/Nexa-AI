"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  employeeScopeId,
  loadBuilderChatHydrated,
  saveBuilderChat,
  type BuilderLine,
} from "@/lib/agentBuilder/chatStore";
import type { AgentProposal } from "@/lib/agentBuilder/types";
import {
  getAgent,
  loadOperatorState,
  updateAgent,
  stepId,
} from "@/lib/operatorStore";
import { patchServerAgent } from "@/lib/serverAgentClient";
import {
  injectNotionParentIntoSteps,
  resolveNotionParentForHire,
} from "@/lib/notionParent";
import {
  classifyEmployeeMessage,
  type IntentContext,
} from "@/lib/employeeIntent";
import { listComposioConnections } from "@/lib/composio/chatTools";
import { authHeaders } from "@/lib/authHeaders";

let connectedCache: { at: number; userId: string; map: Record<string, boolean> } | null = null;
const CONNECTED_TTL_MS = 30_000;

export function EmployeeBuilderChat({
  agentId,
  onRequestWork,
}: {
  agentId: string;
  onRequestWork?: () => void | Promise<void>;
}) {
  const [lines, setLines] = useState<BuilderLine[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const sendLockRef = useRef(false);
  const [hydrated, setHydrated] = useState<{
    scope: string;
    serverAvailable: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const scope = employeeScopeId(agentId);
  const ready = hydrated?.scope === scope;
  const bottomRef = useRef<HTMLDivElement>(null);
  const skipInitialSaveScope = useRef<string | null>(null);
  const [, bump] = useState(0);

  // Read the latest local employee on every render. The parent may hydrate a newly
  // created employee after this component first mounts.
  const intentCtxBase: Omit<IntentContext, "connected"> = (() => {
    const a = getAgent(agentId);
    const schedule = a?.schedule;
    let scheduleLabel = "";
    if (schedule?.enabled && schedule.frequency && schedule.frequency !== "once") {
      scheduleLabel = `${schedule.frequency}${schedule.time ? ` at ${schedule.time}` : ""}`;
    } else {
      scheduleLabel = "on demand";
    }
    return {
      agentName: a?.name || "this employee",
      purpose: a?.purpose,
      description: a?.description,
      actionIds: (a?.steps || []).map((s) => s.actionId),
      stepNames: (a?.steps || []).map((s) => s.name || s.actionId),
      hasSteps: Boolean(a?.steps?.length),
      scheduleLabel,
    };
  })();

  const agentName = intentCtxBase.agentName;

  useEffect(() => {
    let cancelled = false;
    void loadBuilderChatHydrated(scope)
      .then(({ messages, serverAvailable }) => {
        if (cancelled) return;
        skipInitialSaveScope.current = scope;
        setLines(messages);
        setHydrated({ scope, serverAvailable });
      })
      .catch(() => {
        if (cancelled) return;
        skipInitialSaveScope.current = scope;
        setLines([]);
        setHydrated({ scope, serverAvailable: false });
      });
    return () => {
      cancelled = true;
    };
  }, [scope]);

  useEffect(() => {
    if (!ready) return;
    if (skipInitialSaveScope.current === scope) {
      skipInitialSaveScope.current = null;
      return;
    }
    saveBuilderChat(scope, lines, Boolean(hydrated?.serverAvailable));
  }, [lines, ready, scope, hydrated?.serverAvailable]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lines, busy]);

  const loadConnectedMap = async (): Promise<Record<string, boolean>> => {
    const s = loadOperatorState();
    const uid = s.user?.id || "";
    if (!uid) return {};
    const now = Date.now();
    if (
      connectedCache &&
      connectedCache.userId === uid &&
      now - connectedCache.at < CONNECTED_TTL_MS
    ) {
      return connectedCache.map;
    }
    const out: Record<string, boolean> = {};
    try {
      const listed = await listComposioConnections(uid);
      for (const a of listed.accounts) {
        const tk = String(a.toolkit || "").toLowerCase();
        const status = String(a.status || "").trim();
        if (/^(ACTIVE|CONNECTED|SUCCESS|ENABLED)$/i.test(status) && !a.isDisabled) {
          out[tk] = true;
        }
      }
      connectedCache = { at: now, userId: uid, map: out };
    } catch {
      /* */
    }
    return out;
  };

  const applyProposalToAgent = useCallback(
    async (proposal: AgentProposal) => {
      const s = loadOperatorState();
      const resolved = await resolveNotionParentForHire(s.user?.id);
      let steps = (proposal.steps || []).map((st, i) => ({
        id: stepId(),
        actionId: st.actionId,
        name: st.name || st.actionId,
        order: i,
        config: (st.config || {}) as Record<string, unknown>,
        onError: st.onError || ("stop" as const),
      }));
      if (resolved.parentId) {
        steps = injectNotionParentIntoSteps(
          steps,
          resolved.parentId,
          resolved.parentLabel
        );
      }
      const saved = await patchServerAgent(agentId, {
        name: proposal.name,
        description: proposal.description || proposal.purpose,
        steps,
        schedule: proposal.schedule,
      });
      if (!saved.ok) {
        throw new Error(
          saved.message || "Could not save this employee. Your changes have not been saved yet."
        );
      }
      updateAgent(agentId, {
        name: proposal.name,
        purpose: proposal.purpose || proposal.description,
        description: proposal.description || proposal.purpose,
        steps: steps as any,
        schedule: {
          frequency: proposal.schedule?.frequency || "once",
          time: proposal.schedule?.time || "09:00",
          timezone: proposal.schedule?.timezone || "UTC",
          enabled: Boolean(proposal.schedule?.enabled),
        },
      });
      bump((n) => n + 1);
    },
    [agentId]
  );

  const sendConfigure = async (next: BuilderLine[]) => {
    const s = loadOperatorState();
    const agentRow = getAgent(agentId);
    const existingAgent = agentRow
      ? {
          name: agentRow.name,
          purpose: agentRow.purpose,
          description: agentRow.description,
          steps: (agentRow.steps || []).map((st) => ({
            actionId: st.actionId,
            name: st.name,
            config: st.config || {},
          })),
          schedule: agentRow.schedule,
        }
      : undefined;

    const headers = await authHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/agent-builder", {
      method: "POST",
      headers,
      body: JSON.stringify({
        userId: s.user?.id || "",
        mode: "edit",
        existingAgent,
        messages: next.map((l) => ({ role: l.role, content: l.content })),
      }),
    });
    const data = await res.json();
    const content =
      data.message ||
      (data.declined
        ? "I can only help update this AI employee."
        : "Could not update this employee.");
    setLines((prev) => [
      ...prev,
      { role: "assistant", content, thinking: data.thinking },
    ]);
    if (data.ok && data.proposal) {
      await applyProposalToAgent(data.proposal as AgentProposal);
      setLines((prev) => [
        ...prev,
        { role: "assistant", content: "Saved to your AI Team." },
      ]);
    }
  };

  const sendText = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy || sendLockRef.current) return;
    sendLockRef.current = true;
    setError("");
    const next = [...lines, { role: "user" as const, content: trimmed }];
    setLines(next);
    setBusy(true);
    try {
      const connected = await loadConnectedMap();
      const ctx: IntentContext = {
        ...intentCtxBase,
        connected,
      };

      const result = classifyEmployeeMessage(trimmed, ctx);

      if (result.intent === "configure" || result.suggestConfigure) {
        if (result.message) {
          setLines((prev) => [
            ...prev,
            { role: "assistant", content: result.message },
          ]);
        }
        await sendConfigure(next);
        return;
      }

      // Operational asks (calendars, drafts, research) need a real reply — not a role echo.
      const wantsDeliverable =
        /\b(prepare|draft|write|create|plan|suggest|outline|research|summarize|calendar|captions?|hashtags?|report|email|script|ideas?)\b/i.test(
          trimmed
        ) && result.intent === "chat";

      if (wantsDeliverable || result.intent === "work") {
        try {
          const headers = await authHeaders({
            "Content-Type": "application/json",
          });
          const res = await fetch("/api/nexa/chat", {
            method: "POST",
            headers,
            body: JSON.stringify({
              message: trimmed,
              userName: "",
              agentNames: [agentName],
              systemHint: `You are ${agentName}. Role: ${intentCtxBase.purpose || intentCtxBase.description || "AI employee"}. Produce concrete, structured, useful output. Do not claim external apps were updated unless a tool ran.`,
              history: next.slice(-8).map((l) => ({
                role: l.role,
                content: l.content,
              })),
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (data.ok && typeof data.message === "string" && data.message.trim()) {
            setLines((prev) => [
              ...prev,
              { role: "assistant", content: data.message.trim() },
            ]);
            if (result.shouldStartWork && onRequestWork) {
              try {
                await onRequestWork();
              } catch {
                /* */
              }
            }
            return;
          }
        } catch {
          /* fall back */
        }
      }

      setLines((prev) => [
        ...prev,
        { role: "assistant", content: result.message },
      ]);

      if (result.shouldStartWork && onRequestWork) {
        try {
          await onRequestWork();
        } catch {
          /* parent surfaces errors */
        }
      }
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : "Could not save this employee. Please try again."
      );
    } finally {
      setBusy(false);
      sendLockRef.current = false;
    }
  };

  const sendTextRef = useRef(sendText);
  sendTextRef.current = sendText;

  useEffect(() => {
    if (!ready || typeof window === "undefined") return;
    let hiringRequest = "";
    try {
      const hiringKey = `nexa_hire_hint:${agentId}`;
      hiringRequest = sessionStorage.getItem(hiringKey) || "";
      if (hiringRequest) sessionStorage.removeItem(hiringKey);
    } catch {
      /* session storage may be unavailable */
    }
    if (hiringRequest) {
      void sendTextRef.current(
        `Configure this employee using my original hiring request: ${hiringRequest}`
      );
    }
  }, [ready, agentId]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    await sendText(text);
  };

  return (
    <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          {agentName}
        </h2>
      </div>
      <div className="flex max-h-96 min-h-[10rem] flex-col gap-2 overflow-y-auto px-4 py-3">
        {lines.length === 0 && !busy && (
          <p className="text-sm text-zinc-400 dark:text-zinc-500">
            Message this employee…
          </p>
        )}
        {lines.map((l, i) => (
          <div
            key={i}
            className={
              l.role === "user"
                ? "ml-6 rounded-lg bg-indigo-600 px-3 py-2 text-sm text-white"
                : "mr-6 rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950"
            }
          >
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">
              {l.content}
            </pre>
          </div>
        ))}
        {busy && <p className="text-xs text-zinc-500">Working…</p>}
        {error && <p className="text-xs text-red-600">{error}</p>}
        <div ref={bottomRef} />
      </div>
      <div className="flex gap-2 border-t border-zinc-100 p-3 dark:border-zinc-800">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder="Message…"
          className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          disabled={busy}
        />
        <button
          type="button"
          disabled={busy || !input.trim()}
          onClick={() => void send()}
          className="rounded-lg bg-indigo-600 px-3 py-2 text-sm text-white disabled:opacity-50"
        >
          Send
        </button>
      </div>
    </section>
  );
}
