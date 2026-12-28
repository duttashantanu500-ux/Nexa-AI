import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = (path) => readFile(path, "utf8");

test("team task planning is owner-scoped and binds the assigned employee", async () => {
  const route = await source("src/app/api/nexa/plan/route.ts");
  assert.match(route, /teamTaskId/);
  assert.match(route, /\.eq\("user_id", auth\.userId\)/);
  assert.match(route, /assigned_employee_id/);
  assert.match(route, /String\(data\.assigned_employee_id \|\| ""\) !== employeeId/);
  assert.match(route, /\.eq\("assigned_employee_id", employeeId\)/);
  assert.match(route, /\.is\("task_id", null\)/);
  assert.match(route, /source: teamTask \? "team" : "chat"/);
  assert.match(route, /syncLinkedTeamTask/);
});

test("team assignments execute through the persisted plan and explicit approval APIs", async () => {
  const page = await source("src/app/agents/[id]/page.tsx");
  const branch = page.slice(page.indexOf("if (teamTaskId)"), page.indexOf("let parentId: string | null"));
  assert.match(branch, /\/api\/nexa\/plan/);
  assert.match(branch, /teamTaskId, employeeId: id/);
  assert.match(branch, /window\.confirm/);
  assert.match(branch, /\/api\/nexa\/approve-step/);
  assert.match(branch, /\/api\/nexa\/execute-step/);
  assert.match(branch, /return;/);
});

test("verified execution and owner approval synchronize linked team task status", async () => {
  const executor = await source("src/app/api/nexa/execute-step/route.ts");
  const approval = await source("src/app/api/nexa/approve-step/route.ts");
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.match(executor, /syncLinkedTeamTask\(\{ taskId, userId: auth\.userId \}\)/);
  assert.match(approval, /syncLinkedTeamTask\(\{ taskId, userId: auth\.userId \}\)/);
  assert.match(store, /\.eq\("task_id", params\.taskId\)\.eq\("user_id", params\.userId\)/);
  assert.match(store, /\.from\("nexa_team_tasks"\)/);
  assert.match(store, /step\.verified === true/);
});

test("browser clients cannot forge completed or failed team task statuses", async () => {
  const route = await source("src/app/api/nexa/teams/tasks/route.ts");
  const patch = route.slice(route.indexOf("export async function PATCH"));
  assert.match(patch, /status !== "running"/);
  assert.match(patch, /SERVER_VERIFIED_STATUS_REQUIRED/);
  assert.doesNotMatch(patch, /body\.resultSummary/);
});

test("interrupted team executions are synchronized for owner review without replay", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  const recovery = store.slice(store.indexOf("export async function recoverInterruptedTaskSteps"), store.indexOf("export async function approveTaskStep"));
  assert.match(recovery, /manual verification required/i);
  assert.match(recovery, /affectedTaskIds\.add/);
  assert.match(recovery, /syncLinkedTeamTask\(\{ taskId, userId: params\.userId \}\)/);
});

test("source for the three applied December migrations is restored in the repository", async () => {
  const rate = await source("supabase/migrations/20261209114702_add_auth_rate_limit.sql");
  const mission = await source("supabase/migrations/20261210103210_restore_missions_and_job_queue_schema.sql");
  const deny = await source("supabase/migrations/20261210103919_explicitly_deny_client_access_to_auth_rate_limits.sql");
  assert.match(rate, /create table if not exists public\.nexa_auth_rate_limits/);
  assert.match(rate, /revoke all on function public\.consume_auth_rate_limit/);
  assert.match(mission, /create table if not exists public\.missions/);
  assert.match(mission, /create table if not exists public\.job_queue/);
  assert.match(mission, /using \(\(select auth\.uid\(\)\) = user_id\)/);
  assert.match(deny, /using \(false\)/);
  assert.match(deny, /with check \(false\)/);
});

test("connection slot accounting counts distinct active accounts across every provider page", async () => {
  const accounts = await source("src/lib/composio/accounts.ts");
  assert.match(accounts, /const maxPages = 100/);
  assert.match(accounts, /next_cursor/);
  assert.match(accounts, /seenCursors\.has\(nextCursor\)/);
  assert.match(accounts, /providerReportsMorePages/);
  assert.match(accounts, /One slot per connected account, not per toolkit/);
  assert.match(accounts, /id:\$\{account\.id\}/);
  assert.match(accounts, /auth_config\?\.is_disabled/);
  assert.match(accounts, /reason: "unavailable"/);
});

test("connection documentation matches the Free and Pro product limits", async () => {
  const docs = await source("docs/COMPOSIO.md");
  assert.match(docs, /Free:\*\* 5 fully connected accounts/);
  assert.match(docs, /Pro:\*\* Unlimited Nexa connection slots/);
  assert.doesNotMatch(docs, /3 connected accounts per user/);
});
