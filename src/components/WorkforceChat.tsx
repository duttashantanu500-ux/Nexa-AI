"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  classifyWorkforceMessage,
  type WorkforceContext,
} from "@/lib/workforceIntent";
import { createAgent, loadOperatorState, saveOperatorState } from "@/lib/operatorStore";
import { loadBuilderChatHydrated, saveBuilderChat, employeeConversationScopeId } from "@/lib/agentBuilder/chatStore";
import { listComposioConnections } from "@/lib/composio/chatTools";
import { authHeaders } from "@/lib/authHeaders";
import { isWriteActionSlug } from "@/lib/nexa/actionSafety";

type Line = { role: "user" | "assistant"; content: string };

type ConnAccount = { id: string; toolkit: string; status: string; isDisabled?: boolean };

type PendingPlanStep = {
  toolkit: string;
  toolSlug: string;
  title: string;
  args?: Record<string, unknown>;
  stepIndex: number;
  requiresApproval?: boolean;
  originalMessage: string;
};

function friendlyAppName(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "app";
  const map: Record<string, string> = {
    gmail: "Gmail",
    slack: "Slack",
    notion: "Notion",
    hubspot: "HubSpot",
    github: "GitHub",
    googledrive: "Google Drive",
    googlecalendar: "Google Calendar",
    googlesheets: "Google Sheets",
    googledocs: "Google Docs",
    outlook: "Outlook",
    discord: "Discord",
    linear: "Linear",
    asana: "Asana",
    trello: "Trello",
    jira: "Jira",
    buffer: "Buffer",
    twitter: "X",
    linkedin: "LinkedIn",
    airtable: "Airtable",
    youtube: "YouTube",
    shopify: "Shopify",
    salesforce: "Salesforce",
    stripe: "Stripe",
    zendesk: "Zendesk",
    figma: "Figma",
    clickup: "ClickUp",
    monday: "Monday",
  };
  const key = s.toLowerCase().replace(/\s+/g, "");
  if (map[key]) return map[key];
  return s.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function isActive(status: string, isDisabled?: boolean): boolean {
  if (isDisabled) return false;
  return /^(ACTIVE|CONNECTED|SUCCESS|ENABLED)$/i.test(String(status || "").trim());
}

function looksMultiStep(text: string): boolean {
  const t = text.toLowerCase();
  if (/\b(then|after that|and then|followed by)\b/.test(t)) return true;
  if ((t.match(/\b(and|also)\b/g) || []).length >= 2) return true;
  if (/\b(check|list|get).+\b(add|create|send|post|research)\b/.test(t)) return true;
  if (/\b(lead|customer|crm|follow.?up|pipeline)\b/.test(t)) return true;
  return false;
}



function plainReply(value: string): string {
  const blocked = /\b(?:supabase|database|schema|sql|api|endpoint|backend|server|deployment|migration|provider|model|token|oauth|composio|cron|rls|json|http|rest|webhook|callback|payload|rpc|jwt|idempotency|typescript|react|next\.js|vercel|environment variables?|service role)\b/i;
  const parts = String(value || "").split(/(?<=[.!?])\s+|\n+/);
  const clean = parts.filter((part) => part.trim() && !blocked.test(part)).join(" ").trim();
  return clean || "I can help with your team and connected apps. What would you like to do?";
}

function softError(msg: string): string {
  const m = String(msg || "");
  if (/COMPOSIO|API_KEY|not configured/i.test(m)) {
    return "App connections aren’t available right now. Try again later.";
  }
  if (/not connected|no connected/i.test(m)) {
    return "That app isn’t connected. Open Connections to link it.";
  }
  return (
    m
      .replace(/\bComposio\b/gi, "")
      .replace(/\bOAuth\b/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim() || "Something went wrong. Try again."
  );
}

async function resolveAppFromText(
  text: string,
  userId: string,
  connectedSlugs: string[]
): Promise<{ slug: string; name: string; connected: boolean } | null> {
  try {
    const headers = await authHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/nexa/resolve-app", {
      method: "POST",
      headers,
      body: JSON.stringify({ message: text, userId, connectedSlugs }),
    });
    const data = await res.json().catch(() => ({}));
    if (data.best?.slug) {
      return {
        slug: String(data.best.slug),
        name: String(data.best.name || data.best.slug),
        connected: Boolean(data.best.connected),
      };
    }
    if (Array.isArray(data.apps) && data.apps[0]?.slug) {
      const a = data.apps[0];
      return {
        slug: String(a.slug),
        name: String(a.name || a.slug),
        connected: Boolean(a.connected),
      };
    }
  } catch {
    /* */
  }
  return null;
}

function recordChatUsage(userId: string, by = 2) {
  if (!userId) return;
  void authHeaders({ "Content-Type": "application/json" })
    .then((headers) =>
      fetch("/api/usage/chat", {
        method: "POST",
        headers,
        body: JSON.stringify({ userId, by }),
      })
    )
    .catch(() => {});
}

async function groundedReply(
  text: string,
  ctx: WorkforceContext,
  history: Line[]
): Promise<string | null> {
  try {
    const res = await fetch("/api/nexa/chat", {
      method: "POST",
      headers: await authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        message: text,
        userName: ctx.userName,
        agentNames: ctx.agentNames,
        connectedLabels: ctx.connectedLabels,
        connectionUsed: ctx.connectionUsed,
        connectionLimit: ctx.connectionLimit,
        recentRunCount: ctx.recentRunCount,
        failedRunCount: ctx.failedRunCount,
        history: history.slice(-6).map((l) => ({
          role: l.role,
          content: l.content,
        })),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (data.ok && typeof data.message === "string" && data.message.trim()) {
      return data.message.trim();
    }
  } catch {
    /* */
  }
  return null;
}

async function executeVerifiedStep(params: {
  userId: string;
  toolkit: string;
  toolSlug: string;
  args?: Record<string, unknown>;
  taskId?: string | null;
  stepIndex?: number;
  confirmed?: boolean;
  message?: string;
  connectedAccountId?: string;
}): Promise<{
  ok: boolean;
  status?: string;
  summary?: string;
  formatted?: string;
  error?: string;
}> {
  try {
    const headers = await authHeaders({ "Content-Type": "application/json" });
    if (params.confirmed === true) {
      if (!params.taskId || params.stepIndex === undefined) {
        return { ok: false, error: "This write action has no saved approval record." };
      }
      const approval = await fetch("/api/nexa/approve-step", {
        method: "POST",
        headers,
        body: JSON.stringify({
          userId: params.userId,
          taskId: params.taskId,
          stepIndex: params.stepIndex,
          toolkit: params.toolkit,
          toolSlug: params.toolSlug,
          arguments: params.args || {},
        }),
      });
      const approvalData = await approval.json().catch(() => ({}));
      if (!approval.ok || !approvalData.ok) {
        return { ok: false, status: "failed", error: softError(String(approvalData.error || "Could not persist approval.")) };
      }
    }
    const res = await fetch("/api/nexa/execute-step", {
      method: "POST",
      headers,
      body: JSON.stringify({
        userId: params.userId,
        toolkit: params.toolkit,
        connectedAccountId: params.connectedAccountId,
        toolSlug: params.toolSlug,
        arguments: params.args || {},
        taskId: params.taskId || undefined,
        stepIndex: params.stepIndex,
        confirmed: params.confirmed === true,
        message: params.message || "",
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) {
      return {
        ok: false,
        status: data.status || "failed",
        error: softError(String(data.error || data.summary || "Failed")),
        summary: data.summary,
      };
    }
    return {
      ok: true,
      status: data.status || "completed",
      summary: data.summary,
      formatted: data.formatted || data.summary || "Done.",
    };
  } catch {
    return { ok: false, error: "Could not reach execution service." };
  }
}

export function WorkforceChat({
  agentNames = [],
  agentIdsByName = {},
  recentRunCount = 0,
  failedRunCount = 0,
  agentId,
  employeeName,
  onEmployeeCreated,
}: {
  agentNames?: string[];
  agentIdsByName?: Record<string, string>;
  recentRunCount?: number;
  failedRunCount?: number;
  agentId?: string;
  employeeName?: string;
  onEmployeeCreated?: (id: string) => void;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [conversationAgentId, setConversationAgentId] = useState<string | null>(agentId || null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<ConnAccount[]>([]);
  const [selectedAccounts, setSelectedAccounts] = useState<Record<string, string>>({});
  const toolkitKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const [used, setUsed] = useState(0);
  const [limit, setLimit] = useState(5);
  const [pendingSteps, setPendingSteps] = useState<PendingPlanStep[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!agentId) return;
    let active = true;
    setConversationAgentId(agentId);
    setLines([]);
    void loadBuilderChatHydrated(employeeConversationScopeId(agentId)).then((messages) => {
      if (active) setLines(messages);
    });
    return () => { active = false; };
  }, [agentId]);

  useEffect(() => {
    if (!conversationAgentId || !lines.length) return;
    saveBuilderChat(employeeConversationScopeId(conversationAgentId), lines, conversationAgentId);
  }, [conversationAgentId, lines]);

  const ensureEmployeeForConversation = async (firstMessage: string): Promise<string> => {
    if (conversationAgentId) return conversationAgentId;
    const userId = loadOperatorState().user?.id || "";
    if (!userId) throw new Error("Sign in before starting an employee conversation.");
    const topic = firstMessage.split(/[.!?\n]/)[0].trim().split(/\s+/).slice(0, 5).join(" ").slice(0, 48) || "New conversation";
    const name = `AI Employee — ${topic}`.slice(0, 80);
    const response = await fetch("/api/agents", {
      method: "POST",
      headers: await authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        name,
        description: firstMessage.slice(0, 1000),
        purpose: firstMessage.slice(0, 1000),
        status: "draft",
        steps: [],
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok || typeof data.id !== "string" || !data.id) {
      throw new Error("Could not create your employee. Please try again.");
    }
    const remoteId = data.id;
    const created = createAgent({
      userId,
      name,
      description: firstMessage.slice(0, 1000),
      purpose: firstMessage.slice(0, 1000),
      status: "draft",
      steps: [],
    });
    const id = remoteId;
    if (remoteId && remoteId !== created.id) {
      const latest = loadOperatorState();
      latest.agents = latest.agents.map((a) => a.id === created.id ? { ...a, id: remoteId } : a);
      saveOperatorState(latest);
    }
    setConversationAgentId(id);
    onEmployeeCreated?.(id);
    return id;
  };

  const startNewConversation = () => {
    setConversationAgentId(null);
    setLines([]);
    setPendingSteps([]);
    setActiveTaskId(null);
    setInput("");
  };

  const refreshConnections = useCallback(async () => {
    const s = loadOperatorState();
    const userId = s.user?.id || "";
    if (!userId) return;
    const listed = await listComposioConnections(userId);
    const active = listed.accounts.filter((a) => isActive(a.status, a.isDisabled));
    setAccounts(active);
    setUsed(listed.used);
    setLimit(
      listed.limit == null || listed.limit === undefined
        ? 5
        : Number(listed.limit) || 5
    );
  }, []);

  useEffect(() => {
    void refreshConnections();
  }, [refreshConnections]);

  const ctx: WorkforceContext = useMemo(() => {
    const s = loadOperatorState();
    const labels = accounts.map((a) => friendlyAppName(a.toolkit));
    const slugs = accounts.map((a) => a.toolkit.toLowerCase());
    return {
      userName: s.user?.name || undefined,
      agentNames,
      agentIdsByName,
      recentRunCount,
      failedRunCount,
      connectedLabels: labels,
      connectedSlugs: slugs,
      connectionUsed: used,
      connectionLimit: limit,
    };
  }, [
    agentNames,
    agentIdsByName,
    recentRunCount,
    failedRunCount,
    accounts,
    used,
    limit,
  ]);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [lines, busy]);

  const runAppOperation = async (
    text: string,
    toolkit: string,
    _toolArgs?: Record<string, unknown>
  ) => {
    const s = loadOperatorState();
    const userId = s.user?.id || "";
    if (!userId) {
      setLines((prev) => [
        ...prev,
        { role: "assistant", content: "Sign in to use connected apps." },
      ]);
      return false;
    }

    const listed = await listComposioConnections(userId);
    const active = listed.accounts.filter((a) => isActive(a.status, a.isDisabled));
    setAccounts(active);
    setUsed(listed.used);

    if (!active.length) {
      setLines((prev) => [
        ...prev,
        {
          role: "assistant",
          content:
            "No apps connected yet. Open Connections to search and link an account.",
        },
      ]);
      return false;
    }

    const label = friendlyAppName(toolkit);
    const normalizeToolkit = (value: string) =>
      value.toLowerCase().replace(/[^a-z0-9]/g, "");
    const matches = active.filter(
      (a) => normalizeToolkit(a.toolkit) === normalizeToolkit(toolkit)
    );
    const selectedId = selectedAccounts[toolkitKey(toolkit)];
    const match = selectedId
      ? matches.find((a) => a.id === selectedId)
      : matches.length === 1 ? matches[0] : undefined;
    if (matches.length > 1 && !selectedId) {
      setLines((prev) => [...prev, {
        role: "assistant",
        content: `Multiple ${label} accounts are connected. Choose the account in the selector above, then retry.`,
      }]);
      return false;
    }
    if (selectedId && !match) {
      setSelectedAccounts((prev) => {
        const next = { ...prev };
        delete next[toolkitKey(toolkit)];
        return next;
      });
      setLines((prev) => [...prev, {
        role: "assistant",
        content: `That ${label} selection is no longer available. Refresh Connections and choose again.`,
      }]);
      return false;
    }

    if (!match) {
      const have = active.map((a) => friendlyAppName(a.toolkit)).join(", ");
      setLines((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `${label} isn’t connected. Connected: ${have || "none"}. Open Connections and search for “${label}”.`,
        },
      ]);
      return false;
    }

    let exec: {
      ok: boolean;
      status?: string;
      summary?: string;
      formatted?: string;
      error?: string;
    };

    {
      try {
        const headers = await authHeaders({ "Content-Type": "application/json" });
        const res = await fetch("/api/nexa/read-app", {
          method: "POST",
          headers,
          body: JSON.stringify({
            userId,
            toolkit: match.toolkit,
            connectedAccountId: match.id,
            message: text,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!data.ok) {
          setLines((prev) => [
            ...prev,
            {
              role: "assistant",
              content:
                softError(String(data.error || "")) ||
                `${label} is connected, but I couldn't pick a safe read action. Open an employee to run custom steps.`,
            },
          ]);
          return false;
        }
        exec = {
          ok: true,
          status: data.status || "completed",
          summary: data.summary,
          formatted: data.formatted || data.summary,
        };
      } catch {
        setLines((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `Couldn't reach ${label}. Try again.`,
          },
        ]);
        return false;
      }
    }

    if (!exec.ok) {
      setLines((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `Couldn’t complete that with ${label}. ${softError(exec.error || "")}`,
        },
      ]);
      return false;
    }

    const statusNote =
      exec.status === "partial"
        ? " (no items returned)"
        : exec.status === "completed"
          ? ""
          : ` (${exec.status})`;

    setLines((prev) => [
      ...prev,
      {
        role: "assistant",
        content: `${label}${statusNote}:\n${exec.formatted || exec.summary || "Done."}`,
      },
    ]);
    return true;
  };

  const requestPlan = async (text: string, employeeId?: string) => {
    const s = loadOperatorState();
    const userId = s.user?.id || "";
    const headers = await authHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/nexa/plan", {
      method: "POST",
      headers,
      body: JSON.stringify({
        message: text,
        userId,
        connectedSlugs: accounts.map((a) => a.toolkit),
        agentId: employeeId || conversationAgentId || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) {
      setLines((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.error || "Could not build a plan.",
        },
      ]);
      return;
    }

    const taskId = data.taskId ? String(data.taskId) : null;
    setActiveTaskId(taskId);

    const steps = Array.isArray(data.plan?.steps) ? data.plan.steps : [];
    const runnable: PendingPlanStep[] = [];
    steps.forEach((st: any, idx: number) => {
      if (st && st.toolSlug) {
        runnable.push({
          toolkit: String(st.toolkit || ""),
          toolSlug: String(st.toolSlug || ""),
          title: String(st.title || st.toolSlug || "step"),
          args: st.args && typeof st.args === "object" ? st.args : {},
          stepIndex: idx,
          requiresApproval: Boolean(st.requiresApproval) || !st.readOnly || isWriteActionSlug(st.toolSlug),
          originalMessage: text,
        });
      }
    });
    if (runnable.length && !taskId) {
      setPendingSteps([]);
      setActiveTaskId(null);
      setLines((prev) => [
        ...prev,
        {
          role: "assistant",
          content: "I prepared the plan, but couldn't save its execution record. I won't run actions without a persisted task and approval record. Please retry; no app action was executed.",
        },
      ]);
      return;
    }

    setPendingSteps(runnable);
    setLines((prev) => [
      ...prev,
      {
        role: "assistant",
        content: plainReply(String(data.message || "Plan ready.")),
      },
    ]);
  };

  const runPendingPlan = async () => {
    if (!pendingSteps.length) {
      setLines((prev) => [
        ...prev,
        {
          role: "assistant",
          content: "No pending plan steps. Describe the work first.",
        },
      ]);
      return;
    }

    const s = loadOperatorState();
    const userId = s.user?.id || "";
    if (!userId) {
      setLines((prev) => [
        ...prev,
        { role: "assistant", content: "Sign in required." },
      ]);
      return;
    }

    const steps = [...pendingSteps];
    const taskId = activeTaskId;
    const missingAccountChoice = steps.find((step) => {
      const key = toolkitKey(step.toolkit);
      const matches = accounts.filter((account) => toolkitKey(account.toolkit) === key);
      return matches.length > 1 && !selectedAccounts[key];
    });
    if (missingAccountChoice) {
      setLines((prev) => [...prev, {
        role: "assistant",
        content: `Choose the ${friendlyAppName(missingAccountChoice.toolkit)} account in the selector above before running this plan. Your plan is still waiting.`,
      }]);
      return;
    }
    setPendingSteps([]);

    let completed = 0;
    let partial = 0;
    let failed = 0;
    let skippedPersistenceFailures = 0;

    for (let stepPosition = 0; stepPosition < steps.length; stepPosition++) {
      const step = steps[stepPosition];
      const exec = await executeVerifiedStep({
        userId,
        toolkit: step.toolkit,
        connectedAccountId: selectedAccounts[toolkitKey(step.toolkit)] || accounts.find((account) => toolkitKey(account.toolkit) === toolkitKey(step.toolkit))?.id,
        toolSlug: step.toolSlug,
        args: step.args,
        taskId,
        stepIndex: step.stepIndex,
        confirmed: step.requiresApproval,
        message: step.originalMessage,
      });

      const label = friendlyAppName(step.toolkit);
      if (!exec.ok || exec.status === "failed") {
        failed++;
        setLines((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `${label} — failed: ${softError(exec.error || exec.summary || "")}`,
          },
        ]);
        // Fail closed: later steps may depend on this result.
        for (const skipped of steps.slice(stepPosition + 1)) {
          if (!taskId) continue;
          try {
            const skipResponse = await fetch("/api/nexa/update-step", {
              method: "POST",
              headers: await authHeaders({ "Content-Type": "application/json" }),
              body: JSON.stringify({
                userId, taskId, stepIndex: skipped.stepIndex,
                status: "skipped",
                error: "Skipped because an earlier plan step failed.",
              }),
            });
            const skipData = await skipResponse.json().catch(() => ({}));
            if (!skipResponse.ok || skipData.ok !== true) skippedPersistenceFailures++;
          } catch {
            skippedPersistenceFailures++;
          }
        }
        break;
      }
      if (exec.status === "partial") partial++;
      else completed++;

      setLines((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `${label}${exec.status === "partial" ? " (empty)" : ""}:\n${exec.formatted || exec.summary || "Done."}`,
        },
      ]);
    }

    const finalStatus = failed > 0
      ? (completed + partial > 0 ? "partial" : "failed")
      : partial > 0
        ? "partial"
        : "completed";
    let taskSaved = !taskId && skippedPersistenceFailures === 0;
    if (taskId) {
      try {
        const finalizeResponse = await fetch("/api/nexa/update-task", {
          method: "POST",
          headers: await authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            userId, taskId, status: finalStatus,
            resultSummary: `Verified: ${completed}; empty: ${partial}; failed: ${failed}.`,
          }),
        });
        const finalizeData = await finalizeResponse.json().catch(() => ({}));
        taskSaved = finalizeResponse.ok && finalizeData.ok === true && skippedPersistenceFailures === 0;
      } catch {
        taskSaved = false;
      }
    }
    if (taskSaved) setActiveTaskId(null);
    const historyWarning = taskSaved
      ? ""
      : ` Warning: task history may be incomplete${skippedPersistenceFailures ? ` (${skippedPersistenceFailures} skipped step update(s) failed)` : ""}. Refresh task history and verify the saved status before relying on it.`;
    setLines((prev) => [
      ...prev,
      {
        role: "assistant",
        content: `Plan ${finalStatus} — verified: ${completed}, empty: ${partial}, failed: ${failed} of ${steps.length}. Later steps were stopped after a failure.${historyWarning}`,
      },
    ]);
  };

  const handleResult = async (text: string, employeeId?: string) => {
    const prior = lines;
    setLines((prev) => [...prev, { role: "user", content: text }]);

    if (
      /^(run it|run the plan|execute plan|go ahead|do it|approve|yes|confirm)$/i.test(
        text.trim()
      )
    ) {
      await runPendingPlan();
      return;
    }

    if (looksMultiStep(text) || /\b(send|compose|email|post|publish|create|delete|update|invite|upload)\b/i.test(text)) {
      await requestPlan(text, employeeId);
      return;
    }

    const result = classifyWorkforceMessage(text, ctx);

    if (result.hireHint && typeof window !== "undefined") {
      try {
        sessionStorage.setItem("nexa_hire_hint", result.hireHint);
      } catch {
        /* */
      }
    }

    if (result.intent === "app_operation") {
      let toolkit = result.toolkit;
      if (!toolkit) {
        const s = loadOperatorState();
        const resolved = await resolveAppFromText(
          text,
          s.user?.id || "",
          accounts.map((a) => a.toolkit)
        );
        if (resolved) toolkit = resolved.slug;
      }
      if (toolkit) {
        await runAppOperation(text, toolkit, result.toolArgs);
        return;
      }
    }

    if (/\b(support|connect|use|integrate|link|add)\b/i.test(text)) {
      const s = loadOperatorState();
      const resolved = await resolveAppFromText(
        text,
        s.user?.id || "",
        accounts.map((a) => a.toolkit)
      );
      if (resolved) {
        if (resolved.connected) {
          setLines((prev) => [
            ...prev,
            {
              role: "assistant",
              content: `${resolved.name} is connected. Try “check ${resolved.name}” for a read, or open the employee to run write steps.`,
            },
          ]);
        } else {
          setLines((prev) => [
            ...prev,
            {
              role: "assistant",
              content: `${resolved.name} is available. Open Connections and search for “${resolved.name}” to link it.`,
            },
          ]);
          window.setTimeout(() => router.push("/connections"), 400);
        }
        return;
      }
    }

    if (result.intent === "list_connected") {
      await refreshConnections();
      const listed = await listComposioConnections(
        loadOperatorState().user?.id || ""
      );
      const active = listed.accounts.filter((a) => isActive(a.status, a.isDisabled));
      const labels = active.map((a) => friendlyAppName(a.toolkit));
      const lim =
        listed.limit == null ? "∞" : String(listed.limit || 5);
      const msg =
        labels.length > 0
          ? `Connected (${listed.used}/${lim}): ${labels.join(", ")}.`
          : `Nothing connected (${listed.used}/${lim} slots). Search 1,000+ apps on Connections.`;
      setLines((prev) => [...prev, { role: "assistant", content: msg }]);
      if (!labels.length && result.navigateTo) {
        window.setTimeout(() => router.push(result.navigateTo!), 400);
      }
      return;
    }

    const needsBrain =
      result.intent === "chat" ||
      result.intent === "capabilities" ||
      result.intent === "clarify" ||
      result.intent === "unsupported" ||
      (text.length > 40 && !result.navigateTo);

    if (needsBrain && !result.navigateTo) {
      const smart = await groundedReply(text, ctx, [
        ...prior,
        { role: "user", content: text },
      ]);
      if (smart) {
        setLines((prev) => [...prev, { role: "assistant", content: smart }]);
        return;
      }
    }

    setLines((prev) => [
      ...prev,
      { role: "assistant", content: plainReply(result.message) },
    ]);

    if (result.navigateTo) {
      window.setTimeout(() => router.push(result.navigateTo!), 280);
    }
  };

  const send = async () => {
    const t = input.trim();
    if (!t || busy) return;
    setInput("");
    setBusy(true);
    try {
      const employeeId = await ensureEmployeeForConversation(t);
      await handleResult(t, employeeId);
      const uid = loadOperatorState().user?.id || "";
      recordChatUsage(uid, 2);
    } catch (error) {
      setLines((prev) => [...prev, {
        role: "assistant",
        content: softError(error instanceof Error ? error.message : "Could not start this chat. Please try again."),
      }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="min-w-0 max-w-full overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            {employeeName && conversationAgentId === agentId ? employeeName : (conversationAgentId ? "Employee conversation" : "New employee chat")}
          </h2>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Each new chat creates its own AI employee and saves this conversation
          </p>
        </div>
        <button type="button" onClick={startNewConversation} disabled={busy} className="shrink-0 rounded-lg border border-indigo-300 px-3 py-2 text-xs font-medium text-indigo-700 transition active:scale-95 disabled:opacity-50 dark:border-indigo-700 dark:text-indigo-300">
          New chat
        </button>
        {agentId && conversationAgentId && conversationAgentId !== agentId && (
          <Link href={`/agents/${conversationAgentId}`} className="shrink-0 rounded-lg border border-emerald-300 px-3 py-2 text-xs font-medium text-emerald-700 dark:border-emerald-700 dark:text-emerald-300">
            Open employee
          </Link>
        )}
      </div>
      {accounts.some((a) => accounts.filter((b) => toolkitKey(b.toolkit) === toolkitKey(a.toolkit)).length > 1) && (
        <div className="space-y-2 border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
          <p className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Choose which connected account Nexa should use</p>
          {Array.from(new Set(accounts.filter((a) => accounts.filter((b) => toolkitKey(b.toolkit) === toolkitKey(a.toolkit)).length > 1).map((a) => toolkitKey(a.toolkit)))).map((key) => {
            const group = accounts.filter((a) => toolkitKey(a.toolkit) === key);
            return (
              <label key={key} className="flex flex-col gap-1 text-xs text-zinc-500">
                {friendlyAppName(group[0].toolkit)}
                <select
                  value={selectedAccounts[key] || ""}
                  onChange={(e) => setSelectedAccounts((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                >
                  <option value="">Select account…</option>
                  {group.map((a, i) => <option key={a.id} value={a.id}>{friendlyAppName(a.toolkit)} · Account {i + 1} ({a.status})</option>)}
                </select>
              </label>
            );
          })}
        </div>
      )}
      <div ref={chatScrollRef} className="flex max-h-80 min-h-[12rem] flex-col gap-2 overflow-y-auto overscroll-contain px-4 py-3">
        {lines.length === 0 && (
          <div className="space-y-1 text-sm text-zinc-400 dark:text-zinc-500">
            <p>Ask Nexa to check apps, plan work, or run employee steps.</p>
            <p className="text-xs">
              Examples: “check gmail”, “connect Shopify”, “approve” after a plan
            </p>
          </div>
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
          placeholder="Message Nexa…"
          className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-base sm:text-sm dark:border-zinc-700 dark:bg-zinc-950"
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
