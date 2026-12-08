"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  classifyWorkforceMessage,
  type WorkforceContext,
} from "@/lib/workforceIntent";
import { loadOperatorState } from "@/lib/operatorStore";
import { listComposioConnections } from "@/lib/composio/chatTools";
import { getSupabase } from "@/lib/supabase";
import { authHeaders } from "@/lib/authHeaders";

type Line = { role: "user" | "assistant"; content: string };

type ConnAccount = { id: string; toolkit: string; status: string };

type PendingPlanStep = {
  toolkit: string;
  toolSlug: string;
  title: string;
  args?: Record<string, unknown>;
  stepIndex: number;
  requiresApproval?: boolean;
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

function isActive(status: string): boolean {
  return /ACTIVE|CONNECTED|SUCCESS|ENABLED/i.test(String(status || ""));
}

function looksMultiStep(text: string): boolean {
  const t = text.toLowerCase();
  if (/\b(then|after that|and then|followed by)\b/.test(t)) return true;
  if ((t.match(/\b(and|also)\b/g) || []).length >= 2) return true;
  if (/\b(check|list|get).+\b(add|create|send|post|research)\b/.test(t)) return true;
  if (/\b(lead|customer|crm|follow.?up|pipeline)\b/.test(t)) return true;
  return false;
}

function guessTool(
  toolkit: string,
  text: string,
  toolArgs?: Record<string, unknown>
): { slug: string; args: Record<string, unknown> } | null {
  const t = text.toLowerCase();
  const tk = toolkit.toLowerCase().replace(/\s+/g, "");
  const q = String(toolArgs?.query || "").trim();

  if (tk === "gmail" || tk === "googlemail") {
    if (/send|compose|write/.test(t)) return null;
    return {
      slug: "GMAIL_FETCH_EMAILS",
      args: { max_results: /unread|latest|recent/.test(t) ? 5 : 10 },
    };
  }
  if (tk === "slack") {
    if (/send|post|message/.test(t) && !/list|channels?/.test(t)) return null;
    return { slug: "SLACK_LIST_CHANNELS", args: {} };
  }
  if (tk === "notion") {
    if (/create|new page|write/.test(t)) return null;
    return { slug: "NOTION_SEARCH", args: q ? { query: q } : { query: "" } };
  }
  if (tk === "github") {
    if (/issue/.test(t)) return { slug: "GITHUB_LIST_ISSUES_FOR_REPO", args: {} };
    return { slug: "GITHUB_LIST_REPOS_FOR_AUTHENTICATED_USER", args: {} };
  }
  if (tk === "googlecalendar" || tk === "calendar") {
    return { slug: "GOOGLECALENDAR_LIST_EVENTS", args: {} };
  }
  if (tk === "googledrive" || tk === "drive") {
    return { slug: "GOOGLEDRIVE_LIST_FILES", args: {} };
  }
  if (tk === "googlesheets" || tk === "sheets") {
    return { slug: "GOOGLESHEETS_LIST_SPREADSHEETS", args: {} };
  }
  if (tk === "googledocs" || tk === "docs") {
    return { slug: "GOOGLEDOCS_SEARCH_DOCUMENTS", args: q ? { query: q } : {} };
  }
  if (tk === "outlook") {
    if (/send/.test(t)) return null;
    if (/calendar|event/.test(t)) return { slug: "OUTLOOK_LIST_EVENTS", args: {} };
    return { slug: "OUTLOOK_LIST_MESSAGES", args: {} };
  }
  if (tk === "discord") return { slug: "DISCORD_LIST_CHANNELS", args: {} };
  if (tk === "linear") return { slug: "LINEAR_LIST_ISSUES", args: {} };
  if (tk === "asana") return { slug: "ASANA_GET_TASKS", args: {} };
  if (tk === "trello") return { slug: "TRELLO_GET_BOARDS", args: {} };
  if (tk === "jira") return { slug: "JIRA_GET_ALL_PROJECTS", args: {} };
  if (tk === "airtable") return { slug: "AIRTABLE_LIST_BASES", args: {} };
  if (tk === "linkedin") return { slug: "LINKEDIN_GET_PROFILE", args: {} };
  if (tk === "twitter" || tk === "x") return { slug: "TWITTER_USER_LOOKUP_ME", args: {} };
  if (tk === "youtube") return { slug: "YOUTUBE_LIST_CHANNEL_VIDEOS", args: {} };
  if (tk === "hubspot") return { slug: "HUBSPOT_LIST_CONTACTS", args: {} };
  if (tk === "buffer") return { slug: "BUFFER_GET_PENDING_UPDATES", args: {} };
  return null;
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
    const supabase = getSupabase();
    const sessionResult = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    const accessToken = sessionResult.data.session?.access_token;
    if (!accessToken) return null;
    const res = await fetch("/api/nexa/resolve-app", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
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

async function recordChatUsage(userId: string, by = 2) {
  if (!userId) return;
  const supabase = getSupabase();
  const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
  const accessToken = data.session?.access_token;
  if (!accessToken) return;
  void fetch("/api/usage/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ by }),
  }).catch(() => {});
}

async function groundedReply(
  text: string,
  ctx: WorkforceContext,
  history: Line[]
): Promise<string | null> {
  try {
    const headers = await authHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/nexa/chat", {
      method: "POST",
      headers,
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
}): Promise<{
  ok: boolean;
  status?: string;
  summary?: string;
  formatted?: string;
  error?: string;
}> {
  try {
    const headers = await authHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/nexa/execute-step", {
      method: "POST",
      headers,
      body: JSON.stringify({
        userId: params.userId,
        toolkit: params.toolkit,
        toolSlug: params.toolSlug,
        arguments: params.args || {},
        taskId: params.taskId || undefined,
        stepIndex: params.stepIndex,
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
}: {
  agentNames?: string[];
  agentIdsByName?: Record<string, string>;
  recentRunCount?: number;
  failedRunCount?: number;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<ConnAccount[]>([]);
  const [used, setUsed] = useState(0);
  const [limit, setLimit] = useState(5);
  const [pendingSteps, setPendingSteps] = useState<PendingPlanStep[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const refreshConnections = useCallback(async () => {
    const s = loadOperatorState();
    const userId = s.user?.id || "";
    if (!userId) return;
    const listed = await listComposioConnections(userId);
    const active = listed.accounts.filter((a) => isActive(a.status));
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
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lines, busy]);

  const runAppOperation = async (
    text: string,
    toolkit: string,
    toolArgs?: Record<string, unknown>,
    forcedSlug?: string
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
    const active = listed.accounts.filter((a) => isActive(a.status));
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
    const match = active.find(
      (a) =>
        a.toolkit.toLowerCase() === toolkit.toLowerCase() ||
        a.toolkit.toLowerCase().includes(toolkit.toLowerCase()) ||
        toolkit.toLowerCase().includes(a.toolkit.toLowerCase())
    );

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

    const tool = forcedSlug
      ? { slug: forcedSlug, args: toolArgs || {} }
      : guessTool(toolkit, text, toolArgs);

    let exec: {
      ok: boolean;
      status?: string;
      summary?: string;
      formatted?: string;
      error?: string;
    };

    if (tool) {
      exec = await executeVerifiedStep({
        userId,
        toolkit: match.toolkit,
        toolSlug: tool.slug,
        args: tool.args,
      });
    } else {
      try {
        const supabase = getSupabase();
        const { data: sessionData } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
        const accessToken = sessionData.session?.access_token;
        if (!accessToken) throw new Error("Please sign in again.");
        const res = await fetch("/api/nexa/read-app", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({
            userId,
            toolkit: match.toolkit,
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

  const requestPlan = async (text: string) => {
    const supabase = getSupabase();
    const { data: sessionData } = supabase
      ? await supabase.auth.getSession()
      : { data: { session: null } };
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) {
      setLines((prev) => [
        ...prev,
        { role: "assistant", content: "Please sign in again to create a plan." },
      ]);
      return;
    }
    const res = await fetch("/api/nexa/plan", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        message: text,
        connectedSlugs: accounts.map((a) => a.toolkit),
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
          requiresApproval: Boolean(st.requiresApproval) || !st.readOnly || /SEND|CREATE|POST|DELETE|UPDATE|WRITE|PUBLISH|INVITE|INSERT|UPLOAD|REMOVE|ARCHIVE|PATCH/i.test(String(st.toolSlug)),
        });
      }
    });
    setPendingSteps(runnable);

    setLines((prev) => [
      ...prev,
      {
        role: "assistant",
        content: String(data.message || "Plan ready."),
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
    setPendingSteps([]);

    let completed = 0;
    let partial = 0;
    let failed = 0;

    for (const step of steps) {
      const label = friendlyAppName(step.toolkit);
      if (step.requiresApproval) {
        if (!taskId) {
          failed++;
          setLines((prev) => [...prev, { role: "assistant", content: `${label} — approval could not be saved. Please create the plan again.` }]);
          continue;
        }
        const approvalHeaders = await authHeaders({ "Content-Type": "application/json" });
        const approvalRes = await fetch("/api/nexa/approve-step", {
          method: "POST",
          headers: approvalHeaders,
          body: JSON.stringify({ taskId, stepIndex: step.stepIndex, toolSlug: step.toolSlug }),
        });
        const approval = await approvalRes.json().catch(() => ({}));
        if (!approvalRes.ok || !approval.ok) {
          failed++;
          setLines((prev) => [...prev, { role: "assistant", content: `${label} — ${approval.error || "approval could not be recorded"}` }]);
          continue;
        }
      }

      const exec = await executeVerifiedStep({
        userId,
        toolkit: step.toolkit,
        toolSlug: step.toolSlug,
        args: step.args,
        taskId,
        stepIndex: step.stepIndex,
      });

      if (!exec.ok || exec.status === "failed") {
        failed++;
        setLines((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `${label} — failed: ${softError(exec.error || exec.summary || "")}`,
          },
        ]);
        continue;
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

    setActiveTaskId(null);
    setLines((prev) => [
      ...prev,
      {
        role: "assistant",
        content: `Plan finished — verified: ${completed}, empty: ${partial}, failed: ${failed} of ${steps.length}.`,
      },
    ]);
  };

  const handleResult = async (text: string) => {
    const prior = lines;
    setLines((prev) => [...prev, { role: "user", content: text }]);

    if (
      /^(run it|run the plan|execute plan|go ahead|do it|approve|approve and run it|approve and execute|approve then run|yes|confirm)$/i.test(
        text.trim()
      )
    ) {
      await runPendingPlan();
      return;
    }

    if (looksMultiStep(text)) {
      await requestPlan(text);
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
      const active = listed.accounts.filter((a) => isActive(a.status));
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
      { role: "assistant", content: result.message },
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
      await handleResult(t);
      const uid = loadOperatorState().user?.id || "";
      recordChatUsage(uid, 2);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          Nexa
        </h2>
        <p className="mt-0.5 text-[11px] text-zinc-500">
          Real work on connected apps · plan · approve · execute
        </p>
      </div>
      <div className="flex max-h-80 min-h-[12rem] flex-col gap-2 overflow-y-auto px-4 py-3">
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
          placeholder="Message Nexa…"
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
