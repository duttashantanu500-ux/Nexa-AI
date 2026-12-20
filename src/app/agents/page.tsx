"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/PageHeader";
import {
  RobotAvatar,
  RobotAvatarPicker,
  resolveAgentAvatar,
  saveAgentAvatar,
  type RobotAvatarId,
} from "@/components/robots/RobotAvatar";
import {
  loadOperatorState,
  saveOperatorState,
  deleteAgent,
  updateAgent,
} from "@/lib/operatorStore";
import {
  fetchServerAgents,
  deleteServerAgent,
  patchServerAgent,
} from "@/lib/serverAgentClient";
import { listDueAgents } from "@/lib/clientScheduler";
import { statusBadgeClass } from "@/lib/runLifecycle";
import type { Agent } from "@/types";
import { WorkforceChat } from "@/components/WorkforceChat";
import { clearBillingCache, fetchBillingStatus } from "@/lib/clientBilling";

export default function AgentsPage() {
  const router = useRouter();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [dueCount, setDueCount] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editAvatar, setEditAvatar] = useState<RobotAvatarId>("cobalt");
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [avatarTick, setAvatarTick] = useState(0);
  const [seatMax, setSeatMax] = useState(3);

  const refresh = useCallback(async () => {
    const s = loadOperatorState();
    if (!s.user) {
      router.replace("/login");
      return;
    }
    if (!s.user.onboardingCompleted) {
      router.replace("/onboarding");
      return;
    }
    const uid = s.user?.id || "";
    let local = (s.agents || []).filter((a) => String(a.status) !== "archived");
    if (uid) {
      const matched = local.filter((a) => !a.userId || a.userId === uid);
      if (matched.length > 0) local = matched;
    }
    setAgents(local);
    setDueCount(listDueAgents().length);

    try {
      const remote = await fetchServerAgents();
      if (!remote.ok) return;
      const byId = new Map<string, Agent>();
      for (const a of local) byId.set(a.id, a);
      for (const r of remote.agents || []) {
        if (!r?.id) continue;
        const prev = byId.get(r.id);
        byId.set(r.id, {
          ...(prev || ({} as Agent)),
          id: r.id,
          userId: uid || prev?.userId || "",
          name: r.name || prev?.name || "AI Employee",
          description: r.description || prev?.description || "",
          purpose: r.purpose || r.description || prev?.purpose || "",
          status: r.status || prev?.status || "active",
          version: r.version || prev?.version || 1,
          steps: Array.isArray(r.steps) && r.steps.length ? r.steps : prev?.steps || [],
          schedule: prev?.schedule || { frequency: "once", enabled: false },
          tools: prev?.tools || [],
          permissions: prev?.permissions,
          lastRunAt: prev?.lastRunAt ?? null,
          lastRunStatus: prev?.lastRunStatus ?? null,
          createdAt: r.createdAt || prev?.createdAt || new Date().toISOString(),
          updatedAt: r.updatedAt || prev?.updatedAt || new Date().toISOString(),
        } as Agent);
      }
      const merged = Array.from(byId.values()).filter((a) => String(a.status) !== "archived");
      const st = loadOperatorState();
      st.agents = merged;
      saveOperatorState(st);
      setAgents(merged);
    } catch {
      /* keep local */
    }
    try {
      const bill = await fetchBillingStatus();
      if (bill?.limits?.maxAgents) setSeatMax(bill.limits.maxAgents);
    } catch {
      /* keep default */
    }
  }, [router]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onDelete = async (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm("Remove this AI employee? This frees a seat on your plan.")) return;
    setBusyId(id);
    try {
      const remote = await deleteServerAgent(id);
      if (!remote.ok) {
        if (!/not found/i.test(String(remote.message || ""))) {
          alert(remote.message || "Could not remove this employee. Try again.");
          return;
        }
      }
      deleteAgent(id);
      try {
        clearBillingCache();
      } catch {
        /* */
      }
      await refresh();
    } finally {
      setBusyId("");
    }
  };

  const openEdit = (a: Agent, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setEditId(a.id);
    setEditName(a.name || "");
    setEditAvatar(resolveAgentAvatar(a.id));
    setEditError("");
  };

  const saveEdit = async () => {
    if (!editId) return;
    const name = editName.trim();
    if (!name) {
      setEditError("Name cannot be blank.");
      return;
    }
    if (name.length > 80) {
      setEditError("Keep the name under 80 characters.");
      return;
    }
    setEditBusy(true);
    setEditError("");
    try {
      updateAgent(editId, { name });
      saveAgentAvatar(editId, editAvatar);
      const remote = await patchServerAgent(editId, { name });
      if (!remote.ok && remote.message && !/not found|sign in/i.test(remote.message)) {
        setEditError(remote.message);
      }
      setAvatarTick((t) => t + 1);
      setEditId(null);
      await refresh();
    } catch {
      setEditError("Could not save. Please try again.");
    } finally {
      setEditBusy(false);
    }
  };

  return (
    <AppShell>
      <div className="agents-page mx-auto max-w-3xl space-y-6 px-4 py-8">
        <PageHeader
          title="Your digital team"
          subtitle="Hire AI employees once. Assign work, review results, and reuse them — like a real workforce."
          page="agents"
          actions={
            agents.length >= seatMax ? (
              <Link
                href="/settings#plan"
                className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
              >
                Seats full · Upgrade
              </Link>
            ) : (
              <Link
                href="/agents/new"
                className="rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm shadow-indigo-600/20"
              >
                Hire role
              </Link>
            )
          }
        />

        <p className="text-xs text-zinc-500">
          Seats: {agents.length} / {seatMax}
          {agents.length >= seatMax ? (
            <>
              {" · "}
              <Link href="/settings#plan" className="text-indigo-600 hover:underline">
                Upgrade for more
              </Link>
            </>
          ) : null}
        </p>

        <WorkforceChat
          agentNames={agents.map((a) => a.name).filter(Boolean)}
          agentIdsByName={Object.fromEntries(
            agents.filter((a) => a.name && a.id).map((a) => [a.name as string, a.id])
          )}
          recentRunCount={0}
          failedRunCount={0}
          onEmployeeCreated={refresh}
        />

        {dueCount > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {dueCount} schedule{dueCount === 1 ? "" : "s"} due while this app is open.
          </div>
        )}

        {agents.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-200 bg-white px-6 py-12 text-center dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-950/40">
              <RobotAvatar id="cobalt" size="sm" />
            </div>
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">No employees on your team yet</p>
            <p className="mt-1 text-sm text-zinc-500">
              Open the Hiring Desk, pick a role template, and hire once for ongoing work.
            </p>
            <Link href="/agents/new" className="mt-3 inline-block text-sm text-indigo-600">
              Open Hiring Desk →
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {agents.map((a) => {
              const avatarId = resolveAgentAvatar(a.id);
              return (
                <div
                  key={`${a.id}-${avatarTick}`}
                  className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Link href={`/agents/${a.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                      <RobotAvatar id={avatarId} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">{a.name}</p>
                        <p className="truncate text-sm text-zinc-500">{a.description || a.purpose || "AI employee"}</p>
                      </div>
                    </Link>
                    <span className={statusBadgeClass(String(a.status || "active"))}>
                      {String(a.status || "active")}
                    </span>
                    <button type="button" onClick={(e) => openEdit(a, e)} className="text-sm text-indigo-600">
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={(e) => void onDelete(a.id, e)}
                      className="text-sm text-red-600"
                    >
                      {busyId === a.id ? "…" : "Remove"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {editId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl dark:bg-zinc-900">
              <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Edit employee</h2>
              <label className="mt-4 block text-sm text-zinc-600 dark:text-zinc-400">
                Name
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-950"
                />
              </label>
              <div className="mt-4">
                <p className="text-sm text-zinc-600 dark:text-zinc-400">Avatar</p>
                <RobotAvatarPicker value={editAvatar} onChange={setEditAvatar} />
              </div>
              {editError && <p className="mt-2 text-sm text-red-600">{editError}</p>}
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setEditId(null)} className="rounded-lg px-3 py-2 text-sm text-zinc-600">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={editBusy}
                  onClick={() => void saveEdit()}
                  className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white"
                >
                  {editBusy ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
