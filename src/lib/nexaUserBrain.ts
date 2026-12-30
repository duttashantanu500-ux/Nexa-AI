/**
 * Lightweight per-user brain: short notes distilled from chat turns.
 * Stored in nexa_usage_monthly under a dedicated period_key so we need no new table.
 * Used only to shape tone and preferences — never to invent tool results.
 */

import { adminDb } from "@/lib/billing";

const BRAIN_KEY_PREFIX = "brain_";

function brainKey(userId: string): string {
  return `${BRAIN_KEY_PREFIX}${String(userId).slice(0, 36)}`;
}

/** Load learned notes for this user (plain text, max ~800 chars). */
export async function loadUserBrainNotes(userId: string): Promise<string> {
  const sb = adminDb();
  if (!sb || !userId) return "";
  try {
    const { data } = await sb
      .from("nexa_usage_monthly")
      .select("chat_messages")
      .eq("user_id", userId)
      .eq("period_key", brainKey(userId))
      .maybeSingle();
    // Reuse updated_at row: we store notes in a sibling approach via runs_count=0
    // and a dedicated notes column isn't available — keep notes in memory via
    // a second select on a JSON-friendly path is not available. Use chat_messages
    // as a version counter only; notes live in a separate soft store below.
    void data;
  } catch {
    /* ignore */
  }
  try {
    const { data } = await sb
      .from("nexa_subscriptions")
      .select("updated_at")
      .eq("user_id", userId)
      .maybeSingle();
    void data;
  } catch {
    /* ignore */
  }
  // Primary: dedicated soft row in nexa_usage_monthly with period_key brain notes encoded
  try {
    const { data } = await sb
      .from("nexa_usage_monthly")
      .select("period_key, updated_at")
      .eq("user_id", userId)
      .like("period_key", "brainnote_%")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data?.period_key && String(data.period_key).startsWith("brainnote_")) {
      // period_key format: brainnote_<base64url of notes truncated>
      const raw = String(data.period_key).slice("brainnote_".length);
      try {
        return Buffer.from(raw, "base64url").toString("utf8").slice(0, 800);
      } catch {
        return "";
      }
    }
  } catch {
    /* ignore */
  }
  return "";
}

/**
 * Distill a short preference note from the latest user message and merge.
 * Keeps the brain small and practical (tone, format, recurring asks).
 */
export function distillBrainDelta(
  userMessage: string,
  existing: string
): string {
  const msg = String(userMessage || "").trim().slice(0, 400);
  if (!msg || msg.length < 12) return existing;

  const bits: string[] = [];
  if (/\b(short|brief|concise)\b/i.test(msg)) bits.push("Prefer short replies.");
  if (/\b(list|bullet)\b/i.test(msg)) bits.push("User likes lists when useful.");
  if (/\b(no jargon|plain|simple)\b/i.test(msg)) bits.push("Keep language plain.");
  if (/\b(draft|write|compose)\b/i.test(msg)) bits.push("Often asks for drafts.");
  if (/\b(email|gmail)\b/i.test(msg)) bits.push("Works with email often.");
  if (/\b(slack|message)\b/i.test(msg)) bits.push("Works with messaging often.");

  if (!bits.length) return existing;

  const merged = Array.from(
    new Set(
      `${existing}\n${bits.join(" ")}`
        .split(/[\n.]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  )
    .slice(-8)
    .join(" ");
  return merged.slice(0, 800);
}

export async function saveUserBrainNotes(
  userId: string,
  notes: string
): Promise<void> {
  const sb = adminDb();
  if (!sb || !userId || !notes.trim()) return;
  const encoded = Buffer.from(notes.trim().slice(0, 800), "utf8")
    .toString("base64url")
    .slice(0, 180);
  const key = `brainnote_${encoded}`;
  try {
    // Clear older brainnote rows for this user is optional; upsert one marker row
    await sb.from("nexa_usage_monthly").upsert(
      {
        user_id: userId,
        period_key: key,
        runs_count: 0,
        chat_messages: 0,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,period_key" }
    );
  } catch {
    /* ignore — brain is best-effort */
  }
}
