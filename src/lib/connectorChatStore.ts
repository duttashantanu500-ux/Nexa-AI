/**
 * Client-side persistent chat history per connector (localStorage).
 * Attachments are NEVER persisted — only in-memory for the active turn.
 * Disconnect never deletes threads — history stays viewable.
 */
export type ConnectorChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  /** Filenames only — never store file bytes */
  attachmentNames?: string[];
  /** In-memory preview only; saveConnectorThread deliberately strips image bytes. */
  attachmentPreviewUrls?: string[];
};

export type ConnectorChatThread = {
  slug: string;
  messages: ConnectorChatMessage[];
  updatedAt: string;
};

const KEY = "nexa_connector_chats_v1";

type StoreShape = Record<string, Record<string, ConnectorChatThread>>;

function normalizeSlug(slug: string): string {
  return String(slug || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function readAll(): StoreShape {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(data: StoreShape) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* quota */
  }
}

export function loadConnectorThread(
  userId: string,
  slug: string
): ConnectorChatThread {
  const all = readAll();
  const uid = String(userId || "anon");
  const s = normalizeSlug(slug);
  let existing = all[uid]?.[s];
  if (!existing) {
    const legacy = all[uid]?.[String(slug || "").toLowerCase()];
    if (legacy) existing = legacy;
  }
  if (!existing && uid !== "anon") {
    const anon =
      all["anon"]?.[s] || all["anon"]?.[String(slug || "").toLowerCase()];
    if (anon) existing = anon;
  }
  if (existing && Array.isArray(existing.messages)) {
    return {
      slug: s,
      messages: existing.messages,
      updatedAt: existing.updatedAt || new Date().toISOString(),
    };
  }
  return { slug: s, messages: [], updatedAt: new Date().toISOString() };
}

export function saveConnectorThread(
  userId: string,
  thread: ConnectorChatThread
): void {
  const all = readAll();
  const uid = String(userId || "anon");
  const s = normalizeSlug(thread.slug);
  if (!all[uid]) all[uid] = {};
  const safeMessages = thread.messages.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    createdAt: m.createdAt,
    attachmentNames: m.attachmentNames?.length
      ? m.attachmentNames.map(String).slice(0, 5)
      : undefined,
  }));
  all[uid][s] = {
    slug: s,
    messages: safeMessages.slice(-200),
    updatedAt: new Date().toISOString(),
  };
  writeAll(all);
}

export function listRecentConnectorSlugs(userId: string, limit = 30): string[] {
  const all = readAll();
  const uid = String(userId || "anon");
  const map = { ...(all["anon"] || {}), ...(all[uid] || {}) };
  const threads = Object.values(map);
  return threads
    .filter((t) => t.messages?.length)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, limit)
    .map((t) => t.slug);
}
