/**
 * How Nexa treats connector actions — similar to tool-using assistants.
 * - read: live data from the connected app (no side effects)
 * - draft: text only, never sends/writes until user upgrades to write
 * - write: mutates the app (send, create, update, delete…)
 *
 * Approval modes (client preference, sent on each turn):
 * - ask: every write needs explicit approve (default)
 * - auto_safe: auto-run reads; writes still need approve
 * - auto_all: auto-approve and run writes too (user opts in)
 */

export type ActionKind = "read" | "draft" | "write";
export type ApprovalMode = "ask" | "auto_safe" | "auto_all";

const KEY = "nexa_approval_mode_v1";

export function classifyActionKind(message: string): ActionKind {
  const t = String(message || "").trim();
  if (!t) return "read";

  // Draft is explicit — never a side effect
  if (
    /\b(draft|write a draft|compose a draft|prepare a|wording|rephrase|rewrite)\b/i.test(
      t
    ) &&
    !/\b(send|post|publish|create ticket|create issue)\b/i.test(t)
  ) {
    return "draft";
  }

  const write =
    /\b(send|post|create|update|delete|publish|reply|schedule|invite|upload|remove|archive|compose|write|edit|share|assign|merge|deploy|trigger|push)\b/i.test(
      t
    );
  const read =
    /\b(list|show|get|fetch|check|read|find|search|what|how many|status|summarize|review|scan|open)\b/i.test(
      t
    );

  if (write && !read) return "write";
  if (write && read) {
    // "list then send" still write if send is primary; prefer write when both
    if (/\b(send|post|publish|delete|create)\b/i.test(t)) return "write";
  }
  if (write) return "write";
  return "read";
}

export function loadApprovalMode(): ApprovalMode {
  if (typeof window === "undefined") return "ask";
  try {
    const v = localStorage.getItem(KEY);
    if (v === "auto_safe" || v === "auto_all" || v === "ask") return v;
  } catch {
    /* ignore */
  }
  return "ask";
}

export function saveApprovalMode(mode: ApprovalMode) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* ignore */
  }
}

export const APPROVAL_MODE_LABELS: Record<
  ApprovalMode,
  { title: string; body: string }
> = {
  ask: {
    title: "Approve each write",
    body: "Reads run right away. Sends, creates, and updates wait for your OK.",
  },
  auto_safe: {
    title: "Auto reads only",
    body: "Live reads run automatically. Writes still need your approval.",
  },
  auto_all: {
    title: "Auto-run writes",
    body: "Reads and writes run without asking. You can change this anytime.",
  },
};
