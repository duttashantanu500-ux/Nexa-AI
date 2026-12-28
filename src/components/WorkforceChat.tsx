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
import { clearBillingCache } from "@/lib/clientBilling";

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
    gmail: "Gmail", slack: "Slack", notion: "Notion", hubspot: "HubSpot",
    github: "GitHub", googledrive: "Google Drive", googlecalendar: "Google Calendar",
    googlesheets: "Google Sheets", googledocs: "Google Docs", outlook: "Outlook",
    discord: "Discord", linear: "Linear", asana: "Asana", trello: "Trello",
    jira: "Jira", buffer: "Buffer", twitter: "X", linkedin: "LinkedIn",
    airtable: "Airtable", youtube: "YouTube", shopify: "Shopify",
    salesforce: "Salesforce", stripe: "Stripe", zendesk: "Zendesk",
    figma: "Figma", clickup: "ClickUp", monday: "Monday",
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
  if (
    /\b(hire|create|build|make|set up|setup|add)\b.*\b(employee|assistant|teammate|worker|role)\b/i.test(t) ||
    /\b(ai employee|new employee|hiring desk)\b/i.test(t) ||
    /\b(social media manager|sales manager|research analyst|customer support)\b/i.test(t)
  ) {
    return false;
  }
  if (/\b(then|after that|and then|followed by)\b/.test(t)) return true;
  if ((t.match(/\b(and|also)\b/g) || []).length >= 2) return true;
  if (/\b(check|list|get).+\b(add|create|send|post|research)\b/.test(t)) return true;
  if (/\b(lead|customer|crm|follow.?up|pipeline)\b/.test(t)) return true;
  return false;
}

function deriveHireProfile(text: string): { name: string; description: string; purpose: string } {
  const t = text.trim().replace(/\s+/g, " ");
  const roleMatch =
    t.match(/\b(?:as(?:\s+my)?|who works as(?:\s+my)?|as an?|role of)\s+([^.,;]+)/i) ||
    t.match(/\b(social media manager|sales manager|research analyst|customer support(?: agent)?|marketing manager|content manager|ops manager|operations manager)\b/i);
  let role = (roleMatch?.[1] || roleMatch?.[0] || "").trim();
  if (!role) {
    role = t
      .replace(/^(please\s+)?(create|hire|build|make|set\s*up|add)(\s+an?)?(\s+ai)?(\s+employee)?\s*/i, "")
      .split(/[.\n]/)[0]
      .trim();
  }
  role = role.replace(/^(an?|my|the)\s+/i, "").trim();
  if (role.length > 60) role = role.slice(0, 57) + "…";
  const name =
    role
      .split(" ")
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ")
      .slice(0, 80) || "AI Employee";
  const description = t.length > 280 ? t.slice(0, 277) + "…" : t || `Handles ${name} responsibilities.`;
  return {
    name: /employee|assistant|manager|agent|analyst/i.test(name) ? name : name.slice(0, 80),
    description,
    purpose: description,
  };
}

function isHireRequest(text: string): boolean {
  const t = text.toLowerCase();
  if (/\b(hire|create|build|make|set up|setup|add)\b.*\b(employee|assistant|teammate|worker|role)\b/.test(t)) return true;
  if (/\b(ai employee|new employee)\b/.test(t)) return true;
  if (/\b(social media|content|research|sales|ops|operations|marketing|support|customer)\b.*\b(employee|assistant|manager|agent|analyst)\b/.test(t)) return true;
  return false;
}

function softError(msg: string): string {
  const m = String(msg || "");
  if (/COMPOSIO|API_KEY|not configured/i.test(m)) return "App connections aren’t available right now. Try again later.";
  if (/not connected|no connected/i.test(m)) return "That app isn’t connected. Open Connections to link it.";
  return m.replace(/\bComposio\b/gi, "").replace(/\bOAuth\b/gi, "").replace(/\s{2,}/g, " ").trim() || "Something went wrong. Try again.";
}

function hireLimitMessage(data: {
  message?: string;
  maxAgents?: number;
  agentsUsed?: number;
}): string {
  const base =
    typeof data.message === "string" && data.message.trim()
      ? data.message.trim()
      : "You’ve reached your AI employee limit.";
  const used =
    typeof data.agentsUsed === "number" && typeof data.maxAgents === "number"
      ? ` (${data.agentsUsed}/${data.maxAgents})`
      : "";
  return `${base}${used}\n\nArchive an employee on the AI Team page, or upgrade to Pro for more seats.`;
}

async function groundedReply(text: string, ctx: WorkforceContext, history: Line[]): Promise<string | null> {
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
        history: history.slice(-6).map((l) => ({ role: l.role, content: l.content })),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (data.ok && typeof data.message === "string" && data.message.trim()) return data.message.trim();
  } catch { /* */ }
  return null;
}

export function WorkforceChat({
  agentNames = [],
  agentIdsByName = {},
  recentRunCount = 0,
  failedRunCount = 0,
  onEmployeeCreated,
}: {
  agentNames?: string[];
  agentIdsByName?: Record<string, string>;
  recentRunCount?: number;
  failedRunCount?: number;
  onEmployeeCreated?: () => void | Promise<void>;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const sendLockRef = useRef(false);
  const navigationPendingRef = useRef(false);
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
    setLimit(listed.limit == null || listed.limit === undefined ? 5 : Number(listed.limit) || 5);
  }, []);

  useEffect(() => { void refreshConnections(); }, [refreshConnections]);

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
  }, [agentNames, agentIdsByName, recentRunCount, failedRunCount, accounts, used, limit]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lines, busy]);

  const requestPlan = async (text: string) => {
    const supabase = getSupabase();
    const { data: sessionData } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) {
      setLines((prev) => [...prev, { role: "assistant", content: "Please sign in again to create a plan." }]);
      return;
    }
    const res = await fetch("/api/nexa/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ message: text, connectedSlugs: accounts.map((a) => a.toolkit) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) {
      setLines((prev) => [...prev, { role: "assistant", content: data.error || "Could not build a plan." }]);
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
    setLines((prev) => [...prev, { role: "assistant", content: String(data.message || "Plan ready.") }]);
  };

  const runPendingPlan = async () => {
    if (!pendingSteps.length) {
      setLines((prev) => [...prev, { role: "assistant", content: "No pending plan steps. Describe the work first." }]);
      return;
    }
    const s = loadOperatorState();
    const userId = s.user?.id || "";
    if (!userId) {
      setLines((prev) => [...prev, { role: "assistant", content: "Sign in required." }]);
      return;
    }
    const steps = [...pendingSteps];
    const taskId = activeTaskId;
    setPendingSteps([]);
    for (const step of steps) {
      const label = friendlyAppName(step.toolkit);
      if (step.requiresApproval) {
        setLines((prev) => [...prev, { role: "assistant", content: `${label} — this step needs your approval. Review it in Activity.` }]);
        continue;
      }
      try {
        const headers = await authHeaders({ "Content-Type": "application/json" });
        const res = await fetch("/api/nexa/execute-step", {
          method: "POST",
          headers,
          body: JSON.stringify({
            userId,
            toolkit: step.toolkit,
            toolSlug: step.toolSlug,
            arguments: step.args || {},
            taskId: taskId || undefined,
            stepIndex: step.stepIndex,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (data.ok) {
          setLines((prev) => [...prev, { role: "assistant", content: `${label}: ${data.formatted || data.summary || "Done."}` }]);
        } else {
          setLines((prev) => [...prev, { role: "assistant", content: `${label}: ${softError(String(data.error || "Failed"))}` }]);
        }
      } catch {
        setLines((prev) => [...prev, { role: "assistant", content: `${label}: Could not reach execution service.` }]);
      }
    }
  };

  const send = async () => {
    const text = input.trim();
    if (!text || busy || sendLockRef.current) return;
    sendLockRef.current = true;
    setInput("");
    setLines((prev) => [...prev, { role: "user", content: text }]);
    setBusy(true);
    try {
      if (/^(run it|run the plan|execute plan|go ahead|do it|approve|approve and run it|approve and execute|approve then run|yes|confirm)$/i.test(text.trim())) {
        await runPendingPlan();

        return;
      }

      const hireFirst = isHireRequest(text);
      if (hireFirst) {
        try {
          const profile = deriveHireProfile(text);
          const headers = await authHeaders({ "Content-Type": "application/json" });
          const res = await fetch("/api/agents", {
            method: "POST",
            headers,
            body: JSON.stringify({
              name: profile.name,
              description: profile.description,
              purpose: profile.purpose,
              status: "active",
              steps: [],
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (data.ok && data.id) {
            try { sessionStorage.setItem(`nexa_hire_hint:${data.id}`, text); } catch { /* */ }
            try { clearBillingCache(); } catch { /* */ }
            setLines((prev) => [
              ...prev,
              {
                role: "assistant",
                content: `Hired **${profile.name}**. They’re on your AI Team with this brief:\n${profile.description}\n\nOpen them anytime to assign work.`,
              },
            ]);
            if (onEmployeeCreated) {
              try { await onEmployeeCreated(); } catch { /* */ }
            }
            navigationPendingRef.current = true;
            window.setTimeout(() => router.push(`/agents/${data.id}`), 500);

            return;
          }
          if (data.limitReached || res.status === 403) {
            setLines((prev) => [
              ...prev,
              { role: "assistant", content: hireLimitMessage(data) },
            ]);
            window.setTimeout(() => router.push("/settings#plan"), 1200);

            return;
          }
          setLines((prev) => [
            ...prev,
            {
              role: "assistant",
              content: typeof data.message === "string" && data.message
                ? data.message
                : "Could not hire that employee. Try again or open Hiring Desk.",
            },
          ]);
          window.setTimeout(() => router.push("/agents/new"), 400);

          return;
        } catch {
          setLines((prev) => [
            ...prev,
            { role: "assistant", content: "Could not hire that employee right now. Open Hiring Desk to try again." },
          ]);

          return;
        }
      }

      // Every fresh workforce conversation becomes a reusable employee. Keep the
      // first message as the employee brief so the chat can be reopened from AI Team.
      // Explicit hire requests are handled above and are not duplicated here.
      try {
        const profile = deriveHireProfile(text);
        const greetingOnly = /^(hi|hello|hey|good morning|good afternoon|good evening|test)\\b[!. ]*$/i.test(text.trim());
        const roleName = /\\b(as my|as an?|role of|manager|analyst|assistant|specialist|coordinator|developer|designer|researcher|writer)\\b/i.test(text);
        const name = greetingOnly || !roleName ? "AI Assistant" : profile.name;
        const description = text.trim().slice(0, 280) || "General-purpose AI employee.";
        const headers = await authHeaders({ "Content-Type": "application/json" });
        const res = await fetch("/api/agents", {
          method: "POST",
          headers,
          body: JSON.stringify({
            name,
            description,
            purpose: description,
            status: "active",
            steps: [],
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (data.ok && data.id) {
          try { sessionStorage.setItem(`nexa_hire_hint:${data.id}`, text); } catch { /* */ }
          try { clearBillingCache(); } catch { /* */ }
          if (onEmployeeCreated) {
            try { await onEmployeeCreated(); } catch { /* */ }
          }
          navigationPendingRef.current = true;
          window.setTimeout(() => router.push(`/agents/${data.id}`), 250);
          return;
        }
        if (data.limitReached || res.status === 403) {
          setLines((prev) => [...prev, { role: "assistant", content: hireLimitMessage(data) }]);
          window.setTimeout(() => router.push("/settings#plan"), 1200);
          return;
        }
        setLines((prev) => [...prev, { role: "assistant", content: data.message || "Could not create your employee. Please try again." }]);
      } catch {
        setLines((prev) => [...prev, { role: "assistant", content: "Could not create your employee right now. Please try again." }]);
      }
      return;
      if (looksMultiStep(text)) {
        await requestPlan(text);

        return;
      }

      const result = classifyWorkforceMessage(text, ctx);

      if (result.intent === "hire") {
        try {
          const profile = deriveHireProfile(text);
          const headers = await authHeaders({ "Content-Type": "application/json" });
          const res = await fetch("/api/agents", {
            method: "POST",
            headers,
            body: JSON.stringify({
              name: profile.name,
              description: profile.description,
              purpose: profile.purpose,
              status: "active",
              steps: [],
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (data.ok && data.id) {
            try {
              sessionStorage.setItem(
                `nexa_hire_hint:${data.id}`,
                result.hireHint || text
              );
            } catch { /* */ }
            try { clearBillingCache(); } catch { /* */ }
            setLines((prev) => [
              ...prev,
              {
                role: "assistant",
                content: `Hired **${profile.name}**. They’re on your AI Team.\n\nOpen them anytime to assign work.`,
              },
            ]);
            if (onEmployeeCreated) {
              try { await onEmployeeCreated(); } catch { /* */ }
            }
            navigationPendingRef.current = true;
            window.setTimeout(() => router.push(`/agents/${data.id}`), 500);

            return;
          }
          if (data.limitReached || res.status === 403) {
            setLines((prev) => [
              ...prev,
              { role: "assistant", content: hireLimitMessage(data) },
            ]);
            window.setTimeout(() => router.push("/settings#plan"), 1200);

            return;
          }
        } catch { /* fall through */ }
        setLines((prev) => [...prev, { role: "assistant", content: result.message || "Open Hiring Desk to hire." }]);

        return;
      }

      if (result.intent === "app_operation" && result.toolkit) {
        await requestPlan(text);

        return;
      }

      if (result.navigateTo) {
        setLines((prev) => [...prev, { role: "assistant", content: result.message }]);
        window.setTimeout(() => router.push(result.navigateTo!), 300);

        return;
      }

      const grounded = await groundedReply(text, ctx, lines);
      setLines((prev) => [
        ...prev,
        { role: "assistant", content: grounded || result.message || "How can I help with your AI team?" },
      ]);
    } catch {
      setLines((prev) => [...prev, { role: "assistant", content: "Something went wrong. Please try again." }]);
    } finally {
      if (!navigationPendingRef.current) {
        setBusy(false);
        sendLockRef.current = false;
      }
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Talk to your AI team</h2>
      </div>
      <div className="flex max-h-96 min-h-[10rem] flex-col gap-2 overflow-y-auto px-4 py-3">
        {lines.length === 0 && !busy && (
          <p className="text-sm text-zinc-400 dark:text-zinc-500">
            Hire an AI employee or describe work for your team…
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
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">{l.content}</pre>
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
          placeholder="Hire a research analyst…"
          className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          disabled={busy}
        />
        <button
          type="button"
          disabled={busy || !input.trim()}
          onClick={() => void send()}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          Send
        </button>
      </div>
    </section>
  );
}
