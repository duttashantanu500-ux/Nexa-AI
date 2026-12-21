/**
 * Persistent AI Employee Builder chat — one conversation per draft/employee.
 * Local cache for instant UI; server sync when signed in (multi-device).
 * Full history stays in UI; the AI API only receives a recent window + summary.
 */
import { getSupabase } from "../supabase";

const KEY_PREFIX = "nexa_employee_builder_chat_v2:";

// Serialize writes per employee so a slower, older request cannot overwrite newer history.
const chatSyncQueues = new Map<string, Promise<void>>();

export type BuilderLine = {
  role: "user" | "assistant";
  content: string;
  thinking?: string[];
  at?: string;
};

function key(scopeId: string) {
  return KEY_PREFIX + scopeId;
}

function isBlankTemplate(content: string): boolean {
  const c = content || "";
  // Pre-chat / empty templates must never reappear
  if (/Status:\s*Needs input/i.test(c) && /Employee:\s*[—-]/i.test(c)) return true;
  if (/Employee:\s*\(loaded\)/i.test(c)) return true;
  if (/Describe the employee you need/i.test(c) && /Status:\s*Needs input/i.test(c)) return true;
  return false;
}

async function authHeader(): Promise<Record<string, string>> {
  const sb = getSupabase();
  if (!sb) return {};
  try {
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token;
    if (token) return { Authorization: `Bearer ${token}` };
  } catch {
    /* */
  }
  return {};
}

export function loadBuilderChat(scopeId: string): BuilderLine[] {
  if (typeof window === "undefined" || !scopeId) return [];
  try {
    const raw = localStorage.getItem(key(scopeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m) =>
          m &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string" &&
          !(m.role === "assistant" && isBlankTemplate(String(m.content)))
      )
      .map((m) => ({
        role: m.role,
        content: String(m.content),
        thinking: Array.isArray(m.thinking) ? m.thinking.map(String) : undefined,
        at: typeof m.at === "string" ? m.at : undefined,
      }));
  } catch {
    return [];
  }
}

export function saveBuilderChat(
  scopeId: string,
  lines: BuilderLine[],
  syncToServer = true
): void {
  if (typeof window === "undefined" || !scopeId) return;
  try {
    localStorage.setItem(key(scopeId), JSON.stringify(lines.slice(-200)));
  } catch {
    /* quota */
  }
  if (syncToServer) void syncBuilderChatToServer(scopeId, lines);
}

export async function fetchBuilderChatFromServer(
  scopeId: string
): Promise<BuilderLine[] | null> {
  const headers = await authHeader();
  if (!headers.Authorization) return null;
  try {
    const res = await fetch(
      `/api/employee-chat?scopeId=${encodeURIComponent(scopeId)}`,
      { headers, cache: "no-store" }
    );
    const data = await res.json();
    if (!data.ok || !Array.isArray(data.messages)) return null;
    return (data.messages as BuilderLine[]).filter(
      (m) => !(m.role === "assistant" && isBlankTemplate(m.content))
    );
  } catch {
    return null;
  }
}

export async function syncBuilderChatToServer(
  scopeId: string,
  lines: BuilderLine[],
  agentId?: string
): Promise<void> {
  if (!scopeId) return;
  const employeeId =
    agentId ||
    (scopeId.startsWith("employee:")
      ? scopeId.slice("employee:".length)
      : undefined);
  const previous = chatSyncQueues.get(scopeId) || Promise.resolve();
  const pending = previous.catch(() => undefined).then(async () => {
    const headers = await authHeader();
    if (!headers.Authorization) return;
    const res = await fetch("/api/employee-chat", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        scopeId,
        messages: lines.slice(-200),
        agentId: employeeId,
      }),
    });
    if (!res.ok) {
      throw new Error("Employee chat could not be saved on the server.");
    }
    const data = await res.json().catch(() => ({}));
    if (!data.ok) {
      throw new Error("Employee chat could not be saved on the server.");
    }
  });
  chatSyncQueues.set(scopeId, pending);
  try {
    await pending;
  } catch {
    /* Keep the local history available while the connection is offline. */
  } finally {
    if (chatSyncQueues.get(scopeId) === pending) {
      chatSyncQueues.delete(scopeId);
    }
  }
}

export async function migrateBuilderChatServer(
  fromScope: string,
  toScope: string,
  agentId?: string
): Promise<void> {
  const headers = await authHeader();
  if (!headers.Authorization) return;
  try {
    await fetch("/api/employee-chat", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        migrateFrom: fromScope,
        migrateTo: toScope,
        agentId,
      }),
    });
  } catch {
    /* */
  }
}

export function migrateBuilderChat(fromScope: string, toScope: string): void {
  if (!fromScope || !toScope || fromScope === toScope) return;
  const lines = loadBuilderChat(fromScope);
  if (!lines.length) return;
  const existing = loadBuilderChat(toScope);
  const merged = existing.length ? [...existing, ...lines] : lines;
  try {
    localStorage.setItem(key(toScope), JSON.stringify(merged.slice(-200)));
    localStorage.removeItem(key(fromScope));
  } catch {
    /* */
  }
  void migrateBuilderChatServer(fromScope, toScope);
}

export async function loadBuilderChatHydrated(
  scopeId: string
): Promise<{ messages: BuilderLine[]; serverAvailable: boolean }> {
  const local = loadBuilderChat(scopeId);
  const remote = await fetchBuilderChatFromServer(scopeId);
  if (remote && remote.length >= local.length) {
    try {
      localStorage.setItem(key(scopeId), JSON.stringify(remote.slice(-200)));
    } catch {
      /* */
    }
    return { messages: remote, serverAvailable: true };
  }
  if (local.length && remote !== null && remote.length < local.length) {
    void syncBuilderChatToServer(scopeId, local);
  }
  // A failed/unauthenticated read is not proof that the server has no history.
  // Keep local edits, but don't overwrite remote history until a read succeeds.
  return { messages: local, serverAvailable: remote !== null };
}

export function draftScopeId(userId: string): string {
  return `draft:${userId || "anon"}`;
}

export function employeeScopeId(agentId: string): string {
  return `employee:${agentId}`;
}
