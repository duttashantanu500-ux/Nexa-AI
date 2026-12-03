"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/PageHeader";
import { loadOperatorState } from "@/lib/operatorStore";
import { authHeaders } from "@/lib/authHeaders";
import { fetchServerAgents } from "@/lib/serverAgentClient";
import type { Agent } from "@/types";

type TeamMember = {
  employee_id: string;
  role_label?: string;
  responsibilities?: string;
};

type TeamRow = {
  id: string;
  name: string;
  objective: string;
  status: string;
  members?: TeamMember[];
};

type TeamTask = {
  id: string;
  team_id: string;
  assigned_employee_id?: string | null;
  title: string;
  status: string;
  result_summary?: string | null;
};

export default function TeamPage() {
  const router = useRouter();
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [employees, setEmployees] = useState<Agent[]>([]);
  const [tasksByTeam, setTasksByTeam] = useState<Record<string, TeamTask[]>>({});
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [objective, setObjective] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [taskTitle, setTaskTitle] = useState<Record<string, string>>({});
  const [taskEmployee, setTaskEmployee] = useState<Record<string, string>>({});
  const [assignBusy, setAssignBusy] = useState<string | null>(null);

  const userId = () => loadOperatorState().user?.id || "";

  const refresh = useCallback(async () => {
    const s = loadOperatorState();
    if (!s.user) {
      router.replace("/login");
      return;
    }
    const uid = s.user.id || "";
    setLoading(true);
    setError("");

    try {
      const headers = await authHeaders();
      const [teamRes, agentRes, tasksRes] = await Promise.all([
        fetch(`/api/nexa/teams?userId=${encodeURIComponent(uid)}`, { headers }).then((r) =>
          r.json().catch(() => ({}))
        ),
        fetchServerAgents(),
        fetch(`/api/nexa/teams/tasks?userId=${encodeURIComponent(uid)}`, { headers }).then(
          (r) => r.json().catch(() => ({}))
        ),
      ]);

      if (Array.isArray(teamRes.teams)) setTeams(teamRes.teams);
      if (teamRes.note) setNote(String(teamRes.note));

      const map: Record<string, TeamTask[]> = {};
      if (Array.isArray(tasksRes.tasks)) {
        for (const t of tasksRes.tasks as TeamTask[]) {
          const key = t.team_id;
          if (!map[key]) map[key] = [];
          map[key].push(t);
        }
      }
      setTasksByTeam(map);

      let list: Agent[] = (s.agents || []).filter(
        (a) => String(a.status) !== "archived"
      );
      if (agentRes.ok && Array.isArray(agentRes.agents)) {
        const byId = new Map<string, Agent>();
        for (const a of list) byId.set(a.id, a);
        for (const r of agentRes.agents) {
          if (!r?.id) continue;
          const prev = byId.get(r.id);
          byId.set(r.id, {
            ...(prev || ({} as Agent)),
            id: r.id,
            name: r.name || prev?.name || "AI Employee",
            description: r.description || prev?.description || "",
            status: r.status || prev?.status || "active",
          } as Agent);
        }
        list = Array.from(byId.values()).filter(
          (a) => String(a.status) !== "archived"
        );
      }
      setEmployees(list);
    } catch {
      setError("Could not load teams.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const createTeam = async () => {
    const uid = userId();
    if (!uid || !name.trim()) return;
    setCreating(true);
    setError("");
    try {
      const members = employees
        .filter((e) => selected[e.id])
        .map((e) => ({
          employeeId: e.id,
          roleLabel: e.name,
          responsibilities: e.description || e.purpose || "",
        }));

      const res = await fetch("/api/nexa/teams", {
        method: "POST",
        headers: await authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          userId: uid,
          name: name.trim(),
          objective: objective.trim(),
          members,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!data.ok) {
        setError(
          data.error ||
            "Could not create team. Run schema_teams.sql in Supabase if this is the first time."
        );
        return;
      }
      setName("");
      setObjective("");
      setSelected({});
      await refresh();
    } catch {
      setError("Could not create team.");
    } finally {
      setCreating(false);
    }
  };

  const assignTask = async (teamId: string) => {
    const uid = userId();
    const title = (taskTitle[teamId] || "").trim();
    const employeeId = taskEmployee[teamId] || "";
    if (!uid || !title) return;
    setAssignBusy(teamId);
    setError("");
    try {
      const res = await fetch("/api/nexa/teams/tasks", {
        method: "POST",
        headers: await authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          userId: uid,
          teamId,
          title,
          employeeId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!data.ok) {
        setError(data.error || "Could not assign task.");
        return;
      }
      setTaskTitle((prev) => ({ ...prev, [teamId]: "" }));
      await refresh();
      // Open employee with task context — user still presses Start work (no auto-fake run)
      if (employeeId) {
        const q = new URLSearchParams({
          task: title,
          teamTaskId: String(data.task?.id || ""),
        });
        router.push(`/agents/${employeeId}?${q.toString()}`);
      }
    } catch {
      setError("Could not assign task.");
    } finally {
      setAssignBusy(null);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
        <PageHeader
          title="Teams"
          subtitle="Group real AI employees, assign real tasks. Execution happens on the employee — never simulated."
        />

        {note && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/40 dark:text-amber-100">
            {note}
          </p>
        )}

        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-100">
            {error}
          </p>
        )}

        <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            Create a team
          </h2>
          <div className="mt-3 space-y-3">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Team name"
              className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            />
            <textarea
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="Shared objective (optional)"
              rows={2}
              className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            />
            <div>
              <p className="mb-2 text-xs font-medium text-zinc-500">
                Members (from your AI employees)
              </p>
              {employees.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  No AI employees yet.{" "}
                  <Link href="/agents/new" className="text-indigo-600 underline">
                    Hire one first
                  </Link>
                  .
                </p>
              ) : (
                <ul className="max-h-40 space-y-1 overflow-y-auto">
                  {employees.map((e) => (
                    <li key={e.id}>
                      <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800">
                        <input
                          type="checkbox"
                          checked={Boolean(selected[e.id])}
                          onChange={(ev) =>
                            setSelected((prev) => ({
                              ...prev,
                              [e.id]: ev.target.checked,
                            }))
                          }
                        />
                        <span>{e.name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button
              type="button"
              disabled={creating || !name.trim()}
              onClick={() => void createTeam()}
              className="rounded-lg bg-indigo-600 px-3 py-2 text-sm text-white disabled:opacity-50"
            >
              {creating ? "Creating…" : "Create team"}
            </button>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            Your teams
          </h2>
          {loading ? (
            <p className="text-sm text-zinc-500">Loading…</p>
          ) : teams.length === 0 ? (
            <p className="text-sm text-zinc-500">
              No teams yet. Create one above after hiring AI employees.
            </p>
          ) : (
            <ul className="space-y-3">
              {teams.map((t) => (
                <li
                  key={t.id}
                  className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-medium text-zinc-900 dark:text-zinc-50">
                        {t.name}
                      </h3>
                      {t.objective && (
                        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                          {t.objective}
                        </p>
                      )}
                    </div>
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] uppercase text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                      {t.status}
                    </span>
                  </div>

                  <div className="mt-3">
                    <p className="text-xs font-medium text-zinc-500">Members</p>
                    {(t.members || []).length === 0 ? (
                      <p className="text-sm text-zinc-500">No members assigned.</p>
                    ) : (
                      <ul className="mt-1 space-y-1 text-sm">
                        {(t.members || []).map((m) => {
                          const emp = employees.find(
                            (e) => e.id === m.employee_id
                          );
                          return (
                            <li key={m.employee_id}>
                              <Link
                                href={`/agents/${m.employee_id}`}
                                className="text-indigo-600 hover:underline"
                              >
                                {emp?.name || m.role_label || m.employee_id}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  <div className="mt-4 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                    <p className="text-xs font-medium text-zinc-500">
                      Assign task
                    </p>
                    <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                      <input
                        value={taskTitle[t.id] || ""}
                        onChange={(e) =>
                          setTaskTitle((prev) => ({
                            ...prev,
                            [t.id]: e.target.value,
                          }))
                        }
                        placeholder="Task title"
                        className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                      />
                      <select
                        value={taskEmployee[t.id] || ""}
                        onChange={(e) =>
                          setTaskEmployee((prev) => ({
                            ...prev,
                            [t.id]: e.target.value,
                          }))
                        }
                        className="rounded-lg border border-zinc-200 bg-white px-2 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                      >
                        <option value="">Unassigned</option>
                        {(t.members || []).map((m) => {
                          const emp = employees.find(
                            (e) => e.id === m.employee_id
                          );
                          return (
                            <option key={m.employee_id} value={m.employee_id}>
                              {emp?.name || m.role_label || m.employee_id}
                            </option>
                          );
                        })}
                      </select>
                      <button
                        type="button"
                        disabled={
                          assignBusy === t.id || !(taskTitle[t.id] || "").trim()
                        }
                        onClick={() => void assignTask(t.id)}
                        className="rounded-lg bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                      >
                        {assignBusy === t.id ? "Saving…" : "Assign & open"}
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Opens the employee with this task. Press Start work there — nothing is auto-faked.
                    </p>
                  </div>

                  {(tasksByTeam[t.id] || []).length > 0 && (
                    <div className="mt-3">
                      <p className="text-xs font-medium text-zinc-500">
                        Team tasks
                      </p>
                      <ul className="mt-1 space-y-1 text-sm">
                        {(tasksByTeam[t.id] || []).slice(0, 8).map((task) => {
                          const emp = employees.find(
                            (e) => e.id === task.assigned_employee_id
                          );
                          const href = task.assigned_employee_id
                            ? `/agents/${task.assigned_employee_id}?task=${encodeURIComponent(task.title)}&teamTaskId=${encodeURIComponent(task.id)}`
                            : undefined;
                          return (
                            <li
                              key={task.id}
                              className="flex flex-wrap items-center gap-2 text-zinc-700 dark:text-zinc-300"
                            >
                              <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] uppercase dark:bg-zinc-800">
                                {task.status}
                              </span>
                              <span>{task.title}</span>
                              {href ? (
                                <Link
                                  href={href}
                                  className="text-indigo-600 hover:underline"
                                >
                                  → {emp?.name || "Open employee"}
                                </Link>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className="text-xs text-zinc-500">
          Individual employees:{" "}
          <Link href="/agents" className="text-indigo-600 underline">
            AI team list
          </Link>
        </p>
      </div>
    </AppShell>
  );
}
