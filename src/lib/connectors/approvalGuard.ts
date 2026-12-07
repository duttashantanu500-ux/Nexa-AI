/**
 * Legacy connector routes are not linked to the persisted owner-approval claim.
 * Keep read-only calls available, but fail closed for any mutating action.
 * Mutations must use the owner-approved task-step executor.
 */
const WRITE_ACTIONS = new Set([
  "buffer.create_post",
  "notion.create_page",
  "notion.append_blocks",
  "slack.post_message",
  "ideogram.generate_image",
]);

export function requiresApprovedTaskExecution(actionId: string): boolean {
  const action = String(actionId || "").trim().toLowerCase();
  return WRITE_ACTIONS.has(action) ||
    /(?:^|[._:-])(send|create|post|delete|update|write|publish|invite|insert|upload|remove|archive|patch|generate)(?:$|[._:-])/i.test(action);
}
