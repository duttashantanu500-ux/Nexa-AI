/**
 * Conservative action-safety classifier shared by chat planning and API routes.
 * Unknown verbs should not be assumed safe when they can mutate connected apps.
 */
const WRITE_ACTION_VERBS = new Set([
  "SEND", "CREATE", "ADD", "POST", "DELETE", "UPDATE", "EDIT", "PATCH", "PUT", "UPSERT", "IMPORT", "MERGE",
  "WRITE", "PUBLISH", "INVITE", "INSERT", "UPLOAD", "REMOVE", "MODIFY", "TRASH",
  "UNARCHIVE", "UNSUBSCRIBE", "SUBSCRIBE", "REPLY", "RESPOND", "FORWARD", "DRAFT",
  "ARCHIVE", "LABEL", "STAR", "UNSTAR", "MARK", "MOVE", "COPY", "DUPLICATE",
  "SHARE", "ASSIGN", "COMMENT", "REACT", "SCHEDULE", "CANCEL", "SET", "ENABLE",
  "DISABLE", "COMPLETE", "CLOSE", "PIN", "UNPIN", "FOLLOW", "UNFOLLOW", "RENAME",
  "BULK", "CLEAR", "RESET", "RESTORE", "REVOKE", "GRANT", "DETACH", "ATTACH",
  "ACCEPT", "DECLINE", "APPROVE", "REJECT", "RESOLVE", "SNOOZE", "APPEND", "RUN",
  "EXECUTE", "TRIGGER", "LAUNCH", "START", "STOP", "TRANSFER", "PURCHASE", "CHARGE",
  "REFUND", "PAY", "LOCK", "UNLOCK", "GENERATE",
]);

/** True when an action slug contains a known data-changing operation. */
export function isWriteActionSlug(value: unknown): boolean {
  const slug = String(value || "").trim().toUpperCase();
  if (!slug) return false;

  const tokens = slug.split(/[^A-Z0-9]+/).filter(Boolean);
  if (tokens.some((token) => WRITE_ACTION_VERBS.has(token))) return true;

  // Some provider slugs concatenate the verb and object without separators.
  // Conservative prefix matching favors preventing an accidental write retry.
  return Array.from(WRITE_ACTION_VERBS).some(
    (verb) => slug.startsWith(verb) && slug.length > verb.length
  );
}

/** All data-changing actions require explicit approval, even if a catalogue entry omits it. */
export function requiresApprovalForAction(
  toolSlug: unknown,
  declaredRequiresApproval = false
): boolean {
  return Boolean(declaredRequiresApproval || isWriteActionSlug(toolSlug));
}


/** Normalize AI-generated plan flags so a write can never be stored as read-only. */
export function normalizePlannedAction<T extends {
  toolSlug?: unknown;
  requiresApproval?: boolean;
  readOnly?: boolean;
}>(step: T): T & { requiresApproval: boolean; readOnly: boolean } {
  const write = isWriteActionSlug(step.toolSlug);
  const readOnly = Boolean(step.readOnly) && !write;
  return {
    ...step,
    readOnly,
    requiresApproval: Boolean(step.requiresApproval) || !readOnly,
  };
}
