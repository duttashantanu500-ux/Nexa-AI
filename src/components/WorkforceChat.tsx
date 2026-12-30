"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { authHeaders } from "@/lib/authHeaders";
import { clearBillingCache } from "@/lib/clientBilling";

type Line = { role: "user" | "assistant"; content: string };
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

export function WorkforceChat({
  onEmployeeCreated,
}: {
  onEmployeeCreated?: () => void | Promise<void>;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const sendLockRef = useRef(false);
  const navigationPendingRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lines, busy]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy || sendLockRef.current) return;
    sendLockRef.current = true;
    setInput("");
    setLines((prev) => [...prev, { role: "user", content: text }]);
    setBusy(true);
    try {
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
            try { void Promise.resolve(onEmployeeCreated?.()).catch(() => undefined); } catch { /* */ }
            navigationPendingRef.current = true;
            router.push(`/agents/${data.id}`);

            return;
          }
          if (data.limitReached || res.status === 403) {
            setLines((prev) => [
              ...prev,
              { role: "assistant", content: hireLimitMessage(data) },
            ]);
            router.push("/settings#plan");

            return;
          }
          setLines((prev) => [
            ...prev,
            {
              role: "assistant",
              content: typeof data.message === "string" && data.message
                ? data.message
                : "Could not create that employee. Please try again here, or check your available seats in Settings.",
            },
          ]);

          return;
        } catch {
          setLines((prev) => [
            ...prev,
            { role: "assistant", content: "Could not hire that employee right now. Please try again here." },
          ]);

          return;
        }
      }

      // Every fresh workforce conversation becomes a reusable employee. Keep the
      // first message as the employee brief so the chat can be reopened from AI Team.
      // Explicit hire requests are handled above and are not duplicated here.
      try {
        const profile = deriveHireProfile(text);
        const greetingOnly = /^(hi|hello|hey|good morning|good afternoon|good evening|test)\b[!. ]*$/i.test(text.trim());
        const roleName = /\b(as my|as an?|role of|manager|analyst|assistant|specialist|coordinator|developer|designer|researcher|writer)\b/i.test(text);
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
          try { void Promise.resolve(onEmployeeCreated?.()).catch(() => undefined); } catch { /* */ }
          navigationPendingRef.current = true;
          router.push(`/agents/${data.id}`);
          return;
        }
        if (data.limitReached || res.status === 403) {
          setLines((prev) => [...prev, { role: "assistant", content: hireLimitMessage(data) }]);
          router.push("/settings#plan");
          return;
        }
        setLines((prev) => [...prev, { role: "assistant", content: data.message || "Could not create your employee. Please try again." }]);
      } catch {
        setLines((prev) => [...prev, { role: "assistant", content: "Could not create your employee right now. Please try again." }]);
      }
      return;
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
