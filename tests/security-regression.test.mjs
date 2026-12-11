import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const root = process.cwd();
const source = (path) => readFile(join(root, path), "utf8");

test("sensitive account and execution APIs require a verified session", async () => {
  const paths = [
    "src/app/api/composio/connections/route.ts",
    "src/app/api/composio/connect/route.ts",
    "src/app/api/composio/disconnect/route.ts",
    "src/app/api/nexa/teams/route.ts",
    "src/app/api/nexa/teams/tasks/route.ts",
    "src/app/api/nexa/plan/route.ts",
    "src/app/api/nexa/read-app/route.ts",
    "src/app/api/nexa/resolve-app/route.ts",
    "src/app/api/nexa/execute-step/route.ts",
    "src/app/api/nexa/approve-step/route.ts",
    "src/app/api/usage/chat/route.ts",
    "src/app/api/agent-builder/route.ts",
    "src/app/api/connections/status/route.ts",
    "src/app/api/connections/ideogram/status/route.ts",
    "src/app/api/oauth/notion/start/route.ts",
    "src/app/api/oauth/slack/start/route.ts",
    "src/app/api/oauth/buffer/start/route.ts",
  ];
  for (const path of paths) {
    const text = await source(path);
    assert.match(text, /requireAuthUser/, `${path} must verify the session`);
  }
  const disconnect = await source("src/app/api/composio/disconnect/route.ts");
  assert.match(disconnect, /import \{ requireAuthUser \}/);
});

test("planned writes cannot be executed using client-supplied confirmation flags", async () => {
  const route = await source("src/app/api/nexa/execute-step/route.ts");
  assert.match(route, /claimTaskStep/);
  assert.doesNotMatch(route, /body\.confirmed|body\.allowWrite|messageImpliesWriteConfirmation/);
  assert.match(route, /taskId/);
  assert.match(route, /stepIndex/);
});

test("task-step claims are owner-scoped and atomic", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.match(store, /export async function claimTaskStep/);
  assert.match(store, /\.eq\("user_id", params\.userId\)/);
  assert.match(store, /\.eq\("status", expectedStatus\)/);
  assert.match(store, /\.update\(\{ status: "running"/);
  assert.match(store, /status: stepNeedsApproval\(s\) \? "waiting_approval" : "pending"/);
});

test("approval endpoint only approves the signed-in owner's planned write step", async () => {
  const route = await source("src/app/api/nexa/approve-step/route.ts");
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.match(route, /requireAuthUser/);
  assert.match(route, /approveTaskStep/);
  assert.match(store, /\.eq\("task_id", params\.taskId\)/);
  assert.match(store, /\.eq\("user_id", params\.userId\)/);
  assert.match(store, /status: "approved"/);
  assert.match(store, /approved_at/);
});

test("the Composio debug endpoint cannot create shared debug connections", async () => {
  const route = await source("src/app/api/composio/debug-connect/route.ts");
  assert.doesNotMatch(route, /composioFetch|connected_accounts\/link/);
  assert.match(route, /status: 404/);
});

test("team UI and task API do not expose database setup instructions", async () => {
  const paths = [
    "src/app/team/page.tsx",
    "src/app/api/nexa/teams/route.ts",
    "src/app/api/nexa/teams/tasks/route.ts",
  ];
  for (const path of paths) {
    const text = await source(path);
    assert.doesNotMatch(text, /schema_teams\.sql|Supabase schema missing/i);
  }
});

test("connector tokens fail closed without a dedicated secret and never fall back to memory after database errors", async () => {
  const store = await source("src/lib/connectors/tokenStore.ts");
  assert.match(store, /CONNECTOR_TOKEN_SECRET/);
  assert.match(store, /at least 32 characters/);
  assert.doesNotMatch(store, /nexa-dev-only-change-me|NOTION_CLIENT_SECRET \|\|\s*process\.env\.SLACK_CLIENT_SECRET/);
  assert.match(store, /createHmac\("sha256", secret\)/);
  assert.match(store, /timingSafeEqual/);
  assert.match(store, /if \(error\) \{[\s\S]*?return null;/);
  assert.match(store, /!admin && process\.env\.NODE_ENV !== "production"\) for \(const \[k, ciphertext\] of memory\.entries\(\)\)/);
  assert.match(store, /Could not securely save this connection/);
});


test("custom MCP client has no outbound network path until safe egress is deployed", async () => {
  const client = await source("src/lib/mcp/client.ts");
  assert.doesNotMatch(client, /fetch\(|new URL\(|AbortController/);
  assert.match(client, /return \{ ok: false, error: DISCOVERY_DISABLED \}/);
  assert.match(client, /return \{ ok: false, error: EXECUTION_DISABLED \}/);
});

test("search provider status requires authentication and never triggers billable provider probes", async () => {
  const route = await source("src/app/api/tools/search-status/route.ts");
  assert.match(route, /requireAuthUser/);
  assert.match(route, /Cache-Control.*no-store/);
  assert.doesNotMatch(route, /generateContent|google_search|AbortSignal\.timeout|fetch\(/);
});


test("Composio health diagnostics require a verified session", async () => {
  const route = await source("src/app/api/composio/health/route.ts");
  assert.match(route, /requireAuthUser/);
  assert.match(route, /status: 401/);
});

test("scheduled mission status never exposes internal database setup instructions", async () => {
  const route = await source("src/app/api/cron/schedules/route.ts");
  assert.doesNotMatch(route, /SUPABASE_SERVICE_ROLE_KEY|missions_schema\.sql/);
  assert.match(route, /Scheduled tasks are temporarily unavailable/);
});


test("MCP discovery and connectivity probes fail closed until safe outbound egress exists", async () => {
  const paths = [
    "src/app/api/connections/mcp/connect/route.ts",
    "src/app/api/connections/mcp/test/route.ts",
    "src/app/api/mcp/discover/route.ts",
  ];
  for (const path of paths) {
    const route = await source(path);
    assert.match(route, /requireAuthUser/);
    assert.match(route, /status: 503/);
    assert.doesNotMatch(route, /discoverMcpTools|connectAndDiscover|testMcpConnection/);
  }
});


test("Composio toolkit catalogue requires a verified session", async () => {
  const route = await source("src/app/api/composio/toolkits/route.ts");
  assert.match(route, /requireAuthUser/);
  assert.match(route, /status: 401/);
  assert.match(route, /Cache-Control.*no-store/);
  const page = await source("src/app/connections/page.tsx");
  assert.match(page, /const headers = await authHeaders\(\)/);
  assert.match(page, /cache: "no-store", headers/);
});


test("incomplete Google and GitHub OAuth flows are disabled until state-bound encrypted storage exists", async () => {
  for (const path of [
    "src/app/api/oauth/google/start/route.ts",
    "src/app/api/oauth/github/start/route.ts",
  ]) {
    const route = await source(path);
    assert.match(route, /status: 503/);
    assert.doesNotMatch(route, /accounts\.google\.com|github\.com\/login\/oauth/);
  }
  for (const path of [
    "src/app/api/oauth/google/callback/route.ts",
    "src/app/api/oauth/github/callback/route.ts",
  ]) {
    const route = await source(path);
    assert.match(route, /NextResponse\.redirect/);
    assert.doesNotMatch(route, /access_token|client_secret|saveConnection/);
  }
  const config = await source("src/lib/connections/config.ts");
  assert.match(config, /provider: "github",[\s\S]*?configured: false/);
  assert.match(config, /provider: "gmail",[\s\S]*?configured: googleOk[\s\S]*?oauthSupported: false/);
});


test("Dodo webhook delivery claims are atomic, retryable, and fail closed", async () => {
  const route = await source("src/app/api/billing/webhook/route.ts");
  const migration = await source("supabase/migrations/20261207103231_make_dodo_webhook_claims_atomic.sql").catch(() => "");
  assert.match(route, /claim_nexa_webhook_event/);
  assert.match(route, /finish_nexa_webhook_event/);
  assert.match(route, /claim === "processed"/);
  assert.match(route, /claim === "processing"/);
  assert.match(route, /claim !== "claimed"/);
  assert.match(route, /status: 503/);
  assert.match(route, /status: 500/);
  assert.match(route, /return false/);
  assert.doesNotMatch(route, /\.from\("nexa_webhook_events"\)\.upsert/);
  assert.match(migration, /on conflict \(webhook_id\) do update/);
  assert.match(migration, /interval '5 minutes'/);
  assert.match(migration, /revoke all on function public\.claim_nexa_webhook_event/);
});


test("webhook claim ownership and run counters are concurrency-safe", async () => {
  const migration = await source("supabase/migrations/20261207103815_fix_webhook_claim_ownership_and_atomic_usage.sql");
  const route = await source("src/app/api/billing/webhook/route.ts");
  const billing = await source("src/lib/billing.ts");
  assert.ok(migration.includes("return 'claimed'"));
  assert.ok(migration.includes("on conflict (webhook_id) do update"));
  assert.ok(migration.includes("create or replace function public.increment_nexa_run_count"));
  assert.ok(migration.includes("runs_count = coalesce(public.nexa_usage_monthly.runs_count, 0) + 1"));
  assert.ok(route.includes('claim !== "claimed"'));
  assert.ok(billing.includes('rpc("increment_nexa_run_count"'));
  assert.ok(!billing.includes("const existing = await getRunsUsed(userId, periodStart);"));
});


test("monthly run quota is enforced atomically under concurrent requests", async () => {
  const migration = await source("supabase/migrations/20261207104142_enforce_monthly_run_limit_atomically.sql");
  const billing = await source("src/lib/billing.ts");
  const route = await source("src/app/api/billing/record-run/route.ts");
  assert.ok(migration.includes("p_max_runs integer"));
  assert.ok(migration.includes("runs_count, 0) < p_max_runs"));
  assert.ok(migration.includes("return null"));
  assert.ok(billing.includes("p_max_runs: maxRuns"));
  assert.ok(route.includes("if (next == null)"));
  assert.ok(route.includes("status: 403"));
});


test("employee versions and schedules are saved in one owner-checked database transaction", async () => {
  const store = await source("src/lib/serverAgents.ts");
  const migration = await source("supabase/migrations/20261207104642_atomic_employee_version_and_schedule_persistence.sql");
  assert.match(store, /rpc\("save_nexa_agent"/);
  assert.match(store, /rpc\("set_nexa_agent_status"/);
  assert.match(store, /if \(error\)[\s\S]*?No changes were saved/);
  assert.match(store, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(store, /NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  assert.match(migration, /for update/);
  assert.match(migration, /insert into public\.nexa_agent_versions/);
  assert.match(migration, /update public\.nexa_schedules/);
  assert.match(migration, /revoke all on function public\.save_nexa_agent[\s\S]*?from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.save_nexa_agent[\s\S]*?to service_role/);
});

test("service-role credentials are never accepted from NEXT_PUBLIC environment variables", async () => {
  const store = await source("src/lib/connectors/tokenStore.ts");
  assert.match(store, /process\.env\.SUPABASE_SERVICE_ROLE_KEY\?\.trim\(\)/);
  assert.doesNotMatch(store, /NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY/);
});


test("employee schedule outcomes use atomic database counters and timezone-aware next runs", async () => {
  const store = await source("src/lib/serverAgents.ts");
  const migration = await source("supabase/migrations/20261207105005_record_schedule_outcomes_atomically.sql");
  assert.match(store, /rpc\("record_nexa_schedule_failure"/);
  assert.match(store, /rpc\("record_nexa_schedule_success"/);
  assert.match(store, /new Intl\.DateTimeFormat/);
  assert.match(store, /timeZone: timezone/);
  assert.match(store, /timezone: String\(sch\.timezone \|\| "UTC"\)/);
  assert.match(migration, /consecutive_failures = coalesce\(consecutive_failures, 0\) \+ 1/);
  assert.match(migration, /revoke all on function public\.record_nexa_schedule_failure/);
  assert.match(migration, /grant execute on function public\.record_nexa_schedule_success\(uuid\) to service_role/);
});

test("Composio connection limits fail closed when provider account lookup fails", async () => {
  const accounts = await source("src/lib/composio/accounts.ts");
  const connect = await source("src/app/api/composio/connect/route.ts");
  assert.match(accounts, /if \(!res\.ok\)[\s\S]*?throw new Error/);
  assert.match(accounts, /reason: "unavailable"/);
  assert.doesNotMatch(connect, /assertCanAddConnection\(userId, maxConnections\)\.catch/);
  assert.match(connect, /gate\.reason === "unavailable" \? 503 : 403/);
});

test("background Composio execution enforces connected-account ownership", async () => {
  const server = await source("src/lib/connectors/executeServerAction.ts");
  const route = await source("src/app/api/composio/execute/route.ts");
  assert.match(server, /active\.find\(\(account\) => account\.id === params\.connectedAccountId\)/);
  assert.match(server, /That connection is not available on your account/);
  assert.match(route, /!a\.isDisabled/);
  assert.match(route, /active\.find\(\(a\) => a\.id === connectedAccountId\)/);
});


test("saving an inactive employee cannot leave a recurring schedule enabled", async () => {
  const migration = await source("supabase/migrations/20261207105402_disable_schedules_for_inactive_employees.sql");
  assert.match(migration, /p_status in \('active', 'ready'\)/);
  assert.match(migration, /elsif p_status not in \('active', 'ready'\)[\s\S]*?enabled = false[\s\S]*?next_run_at = null/);
});


test("employee creation uses an unambiguous database return column", async () => {
  const migration = await source("supabase/migrations/20261207105507_qualify_employee_insert_returning_column.sql");
  assert.match(migration, /returning public\.nexa_agents\.id into v_agent_id/);
});


test("no MCP helper can make outbound discovery or tool calls before safe egress exists", async () => {
  const client = await source("src/lib/mcp/client.ts");
  const auth = await source("src/lib/connectors/mcpAuth.ts");
  assert.doesNotMatch(client, /fetch\(|new URL\(|AbortController/);
  assert.match(client, /return \{ ok: false, error: DISCOVERY_DISABLED \}/);
  assert.match(client, /return \{ ok: false, error: EXECUTION_DISABLED \}/);
  assert.match(auth, /Custom server checks are temporarily unavailable/);
  assert.match(auth, /Custom server connections are temporarily unavailable/);
  assert.match(auth, /Run this tool from the browser while signed in/);
});


test("legacy Composio execution endpoint cannot bypass approval for write tools", async () => {
  const route = await source("src/app/api/composio/execute/route.ts");
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.match(route, /import \{ isWriteToolSlug \} from "@\/lib\/nexa\/taskStore"/);
  assert.match(route, /if \(isWriteToolSlug\(toolSlug\)\)/);
  assert.match(route, /code: "APPROVAL_REQUIRED"/);
  assert.match(route, /status: 409/);
  assert.match(route, /executeComposioTool\(/);
  assert.match(store, /async function claimTaskStep|export async function claimTaskStep/);
  assert.match(store, /step\.status !== "approved"/);
  assert.match(store, /\.eq\("status", expectedStatus\)/);
});



test("legacy native connector routes reject direct write actions", async () => {
  const guard = await source("src/lib/connectors/approvalGuard.ts");
  assert.match(guard, /buffer\.create_post/);
  assert.match(guard, /notion\.create_page/);
  assert.match(guard, /notion\.append_blocks/);
  assert.match(guard, /slack\.post_message/);
  assert.match(guard, /ideogram\.generate_image/);

  for (const path of [
    "src/app/api/connections/buffer/execute/route.ts",
    "src/app/api/connections/ideogram/execute/route.ts",
    "src/app/api/connections/notion/execute/route.ts",
    "src/app/api/connections/slack/execute/route.ts",
  ]) {
    const route = await source(path);
    assert.match(route, /requiresApprovedTaskExecution\(actionId\)/, path);
    assert.match(route, /code: "APPROVAL_REQUIRED"/, path);
    assert.match(route, /status: 409/, path);
  }
});

test("legacy workflow runner cannot bypass persisted approval with client flags", async () => {
  const route = await source("src/app/api/workflows/run/route.ts");
  assert.match(route, /isWriteToolSlug\(String\(step\.actionId \|\| ""\)\)/);
  assert.match(route, /config\.toolSlug \|\| config\.tool_slug/);
  assert.match(route, /code: "APPROVAL_REQUIRED"/);
  assert.match(route, /status: 409/);
});

test("browser connected-app workflow bridge sends the verified session token", async () => {
  const engine = await source("src/lib/workflowEngine.ts");
  const bridge = engine.slice(
    engine.indexOf("async function executeViaComposioBridge"),
    engine.indexOf("async function executeProviderAction")
  );
  assert.match(engine, /async function browserAuthHeaders/);
  assert.match(bridge, /headers: await browserAuthHeaders\(\)/);
});


test("interrupted executions are recovered for the owner without automatically replaying writes", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  const executor = await source("src/app/api/nexa/execute-step/route.ts");
  assert.match(store, /export async function recoverInterruptedTaskSteps/);
  assert.match(store, /\.eq\("user_id", params\.userId\)/);
  assert.match(store, /\.eq\("status", "running"\)/);
  assert.match(store, /\.lt\("started_at", cutoff\)/);
  assert.match(store, /manual verification required/i);
  assert.match(store, /may already have completed/i);
  assert.match(executor, /recoverInterruptedTaskSteps\(\{ userId: auth\.userId/);
  assert.doesNotMatch(store, /status: "pending"[\s\S]{0,120}recoverInterruptedTaskSteps/);
});


test("AI chat model identifiers can be updated without code changes and retired defaults are removed", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  assert.match(route, /getApiKey\("GROQ_MODEL"\) \|\| "llama-3\.3-70b-versatile"/);
  assert.match(route, /getApiKey\("GEMINI_MODEL"\) \|\| "gemini-3\.8-flash"/);
  assert.match(route, /getApiKey\("OPENROUTER_MODEL"\) \|\| "google\/gemini-3\.8-flash"/);
  assert.doesNotMatch(route, /llama-3\.1-8b-instant|gemini-2\.0-flash|google\/gemini-2\.5-flash/);
});


test("task and step result mutations are scoped to the authenticated owner", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  const executor = await source("src/app/api/nexa/execute-step/route.ts");
  const taskUpdater = store.slice(store.indexOf("export async function updateTaskStatus"), store.indexOf("export async function updateStepResult"));
  const stepUpdater = store.slice(store.indexOf("export async function updateStepResult"), store.indexOf("Recover stale running steps"));
  assert.match(taskUpdater, /userId: string/);
  assert.match(taskUpdater, /\.eq\("user_id", params\.userId\)/);
  assert.match(stepUpdater, /userId: string/);
  assert.match(stepUpdater, /\.eq\("user_id", params\.userId\)/);
  assert.match(executor, /updateTaskStatus\(\{ taskId, userId: auth\.userId/);
  assert.match(executor, /updateStepResult\(\{ taskId, userId: auth\.userId/);
});


test("Buffer OAuth state uses a strong HMAC key and constant-time verification", async () => {
  const auth = await source("src/lib/connectors/bufferAuth.ts");
  assert.match(auth, /createHmac\("sha256", secret\)/);
  assert.match(auth, /timingSafeEqual\(supplied, calculated\)/);
  assert.match(auth, /CONNECTOR_TOKEN_SECRET\?\.trim\(\)/);
  assert.match(auth, /secret\.length < 32/);
  assert.doesNotMatch(auth, /nexa-dev-only-change-me|BUFFER_CLIENT_ID \|\|/);
  assert.match(auth, /age < 0 \|\| age > 15 \* 60 \* 1000/);
});


test("Slack and Notion OAuth state signs and verifies the same full HMAC digest", async () => {
  const store = await source("src/lib/connectors/tokenStore.ts");
  const signer = store.slice(store.indexOf("export function signOAuthState"), store.indexOf("/** Verify signed OAuth state"));
  const verifier = store.slice(store.indexOf("export function verifyOAuthState"));
  assert.match(signer, /createHmac\("sha256", secret\)/);
  assert.match(signer, /\.digest\("base64url"\)/);
  assert.match(verifier, /createHmac\("sha256", secret\)/);
  assert.match(verifier, /\.digest\("base64url"\);/);
  assert.doesNotMatch(verifier, /\.slice\(0, 32\)/);
  assert.match(verifier, /timingSafeEqual\(supplied, calculated\)/);
});


test("scheduled mission execution binds the queued job owner to the mission lookup", async () => {
  const store = await source("src/lib/serverMissions.ts");
  const route = await source("src/app/api/cron/schedules/route.ts");
  const lookup = store.slice(store.indexOf("export async function getMissionRow"), store.indexOf("export async function listDueScheduledMissions"));
  assert.match(lookup, /getMissionRow\(id: string, userId: string\)/);
  assert.match(lookup, /\.eq\("id", id\)/);
  assert.match(lookup, /\.eq\("user_id", userId\)/);
  assert.match(route, /runMissionJob\(missionId: string, userId: string\)/);
  assert.match(route, /getMissionRow\(missionId, userId\)/);
  assert.match(route, /runMissionJob\(job\.mission_id, job\.user_id\)/);
});


test("scheduled job completion and failure updates are scoped to the queued owner", async () => {
  const store = await source("src/lib/serverMissions.ts");
  const route = await source("src/app/api/cron/schedules/route.ts");
  assert.match(store, /completeJob\(id: string, userId: string\)/);
  assert.match(store, /failJob\(id: string, userId: string, err: string/);
  assert.match(store, /\.eq\("id", id\)[\s\S]*?\.eq\("user_id", userId\)/);
  assert.match(route, /completeJob\(job\.id, job\.user_id\)/);
  assert.match(route, /failJob\(job\.id, job\.user_id,/);
});


test("server mission persistence requires a server credential, not the public anon key", async () => {
  const store = await source("src/lib/serverMissions.ts");
  const adminClient = store.slice(store.indexOf("function adminClient"), store.indexOf("export function hasServerMissions"));
  const configured = store.slice(store.indexOf("export function hasServerMissions"), store.indexOf("export async function upsertServerMission"));
  assert.match(adminClient, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(adminClient, /SUPABASE_SERVICE_KEY/);
  assert.doesNotMatch(adminClient, /NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  assert.match(configured, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(configured, /SUPABASE_SERVICE_KEY/);
  assert.doesNotMatch(configured, /NEXT_PUBLIC_SUPABASE_ANON_KEY/);
});


test("existing accounts can password-verify into login while new accounts still require email confirmation", async () => {
  const route = await source("src/app/api/auth/ensure-confirmed/route.ts");
  const auth = await source("src/lib/auth.ts");
  assert.match(route, /signInWithPassword\(\{ email, password \}\)/);
  assert.match(route, /EXISTING_ACCOUNT_CUTOFF/);
  assert.match(route, /createdAt >= EXISTING_ACCOUNT_CUTOFF/);
  assert.match(route, /needsEmailConfirmation:\s*true/);
  assert.match(route, /admin\.auth\.admin\.updateUserById/);
  assert.match(route, /email_confirm:\s*true/);
  assert.match(route, /MAX_BODY_BYTES/);
  assert.match(route, /req\.text\(\)/);
  assert.match(auth, /fetch\("\/api\/auth\/ensure-confirmed"/);
  assert.match(auth, /sb\.auth\.signInWithPassword\(\{ email, password \}\)/);
  assert.match(auth, /hydrateLocalFromCloud\(retry\.data\.user\.id\)/);
});


test("privileged employee-chat and billing helpers never fall back to the public anon key", async () => {
  for (const path of ["src/lib/employeeChatServer.ts", "src/lib/billing.ts"]) {
    const text = await source(path);
    assert.match(text, /SUPABASE_SERVICE_ROLE_KEY/);
    assert.doesNotMatch(text, /SUPABASE_SERVICE_ROLE_KEY\s*\|\|\s*process\.env\.NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  }
});


test("team task API does not accept client-forged terminal statuses", async () => {
  const route = await source("src/app/api/nexa/teams/tasks/route.ts");
  assert.match(route, /status !== "running"/);
  assert.match(route, /SERVER_VERIFIED_STATUS_REQUIRED/);
  assert.match(route, /status:\s*409/);
  assert.match(route, /\.eq\("user_id", userId\)/);
});

test("team plans are linked only to the authenticated owner's matching employee assignment", async () => {
  const route = await source("src/app/api/nexa/plan/route.ts");
  assert.match(route, /\.eq\("user_id", auth\.userId\)/);
  assert.match(route, /assigned_employee_id/);
  assert.match(route, /String\(data\.assigned_employee_id \|\| ""\) !== employeeId/);
  assert.match(route, /source: teamTask \? "team" : "chat"/);
  assert.match(route, /employeeId: teamTask \? employeeId : undefined/);
  assert.match(route, /\.eq\("assigned_employee_id", employeeId\)/);
  assert.match(route, /\.is\("task_id", null\)/);
  assert.match(route, /task_id: taskId/);
  assert.match(route, /listUserAccounts\(userId\)/);
  assert.doesNotMatch(route, /body\.connectedSlugs/);
});

test("team task browser updates cannot forge summaries or terminal results", async () => {
  const route = await source("src/app/api/nexa/teams/tasks/route.ts");
  const patch = route.slice(route.indexOf("export async function PATCH"));
  assert.match(patch, /status !== "running"/);
  assert.match(patch, /SERVER_VERIFIED_STATUS_REQUIRED/);
  assert.doesNotMatch(patch, /body\.resultSummary/);
  assert.doesNotMatch(patch, /patch\.result_summary/);
  assert.match(patch, /\.eq\("user_id", userId\)/);
});

test("employee team assignments use persisted plans and never the legacy browser runner", async () => {
  const page = await source("src/app/agents/[id]/page.tsx");
  const teamBranch = page.slice(page.indexOf("if (teamTaskId)"), page.indexOf("const bill = await fetchBillingStatus"));
  assert.match(teamBranch, /fetch\("\/api\/nexa\/plan"/);
  assert.match(teamBranch, /teamTaskId, employeeId: id/);
  assert.match(teamBranch, /window\.confirm/);
  assert.match(teamBranch, /\/api\/nexa\/approve-step/);
  assert.match(teamBranch, /\/api\/nexa\/execute-step/);
  assert.match(teamBranch, /return;/);
});

test("linked team task state is derived from persisted verified task steps", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  const sync = store.slice(store.indexOf("export async function syncLinkedTeamTask"), store.indexOf("Recover stale running steps"));
  assert.match(sync, /\.from\("nexa_task_steps"\)/);
  assert.match(sync, /\.eq\("task_id", params\.taskId\)/);
  assert.match(sync, /\.eq\("user_id", params\.userId\)/);
  assert.match(sync, /step\.verified === true/);
  assert.match(sync, /\.from\("nexa_team_tasks"\)/);
  assert.match(sync, /\.eq\("task_id", params\.taskId\)/);
  const executor = await source("src/app/api/nexa/execute-step/route.ts");
  const approval = await source("src/app/api/nexa/approve-step/route.ts");
  assert.match(executor, /syncLinkedTeamTask\(\{ taskId, userId: auth\.userId \}\)/);
  assert.match(approval, /syncLinkedTeamTask\(\{ taskId, userId: auth\.userId \}\)/);
});

test("interrupted team execution updates its linked assignment for owner review", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  const recovery = store.slice(store.indexOf("export async function recoverInterruptedTaskSteps"), store.indexOf("Mark a planned write step approved"));
  assert.match(recovery, /manual verification required/i);
  assert.match(recovery, /syncLinkedTeamTask\(\{ taskId: String\(step\.task_id\), userId: params\.userId \}\)/);
});


test("team employee execution stops after a declined, unrecorded, or failed prerequisite step", async () => {
  const page = await source("src/app/agents/[id]/page.tsx");
  const teamBranch = page.slice(page.indexOf("if (teamTaskId)"), page.indexOf("const bill = await fetchBillingStatus"));
  assert.match(teamBranch, /if \(!approvedByOwner\)[\s\S]*?waiting\+\+;[\s\S]*?break;/);
  assert.match(teamBranch, /if \(!approvalRes\.ok \|\| !approval\.ok\)[\s\S]*?failed\+\+;[\s\S]*?break;/);
  assert.match(teamBranch, /if \(!execRes\.ok \|\| !execution\.ok \|\| execution\.status === "failed"\)[\s\S]*?failed\+\+;[\s\S]*?break;/);
});

test("team task status becomes partial when completed or failed steps leave later steps pending", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  const sync = store.slice(store.indexOf("export async function syncLinkedTeamTask"), store.indexOf("Recover stale running steps"));
  assert.match(sync, /states\.includes\("pending"\) && states\.some\(\(value\) =>[\s\S]*?\["completed", "partial", "failed", "cancelled", "skipped"\]/);
  assert.match(sync, /\? "partial"/);
});


test("support requests require a verified session and cannot spoof account identity", async () => {
  const route = await source("src/app/api/support/route.ts");
  assert.match(route, /requireAuthUser\(req\)/);
  assert.match(route, /const userEmail = String\(auth\.user\.email/);
  assert.match(route, /const userId = auth\.userId/);
  assert.doesNotMatch(route, /String\(body\.userEmail|String\(body\.userId/);
});


test("disabled custom tools are not advertised as an available connection", async () => {
  const route = await source("src/app/api/connections/status/route.ts");
  assert.match(route, /mcp:\s*one\("Custom tools",\s*"mcp",\s*false\)/);
});


test("app resolution ignores browser-supplied connected app claims", async () => {
  const route = await source("src/app/api/nexa/resolve-app/route.ts");
  assert.match(route, /Never trust browser-supplied connectedSlugs/);
  assert.match(route, /let connectedSlugs: string\[\] = \[\]/);
  assert.match(route, /listUserAccounts\(userId\)/);
  assert.match(route, /Could not verify your connected apps/);
  assert.doesNotMatch(route, /body\.connectedSlugs/);
});


test("web search and research endpoints bound client-controlled workload inputs", async () => {
  const search = await source("src/app/api/tools/web-search/route.ts");
  assert.match(search, /slice\(0, 500\)/);
  assert.match(search, /Math\.max\(1, Math\.min\(Math\.floor\(requestedResults\), 20\)\)/);
  const execute = await source("src/app/api/missions/execute/route.ts");
  assert.match(execute, /goal\.length > 2000/);
  assert.match(execute, /Math\.max\(1, Math\.min\(Math\.floor\(Number\(body\.maxPages\)\), 10\)\)/);
  const plan = await source("src/app/api/missions/plan/route.ts");
  assert.match(plan, /goal\.length > 2000/);
});

test("chat usage endpoint cannot be used to decrement or inflate usage counters", async () => {
  const route = await source("src/app/api/usage/chat/route.ts");
  assert.match(route, /Math\.max\(1, Math\.min\(Math\.floor\(body\.by\), 2\)\)/);
});


test("arbitrary website fetch routes stay disabled until SSRF-safe egress exists", async () => {
  for (const path of ["src/app/api/fetch-website/route.ts", "src/app/api/analyze-website/route.ts"]) {
    const route = await source(path);
    assert.match(route, /requireAuthUser\(req\)/);
    assert.match(route, /status:\s*503/);
    assert.match(route, /DNS-pinned, private-network-safe egress/);
    assert.doesNotMatch(route, /fetch\(/);
  }
});

test("production token storage never reports ephemeral memory as ready", async () => {
  const store = await source("src/lib/connectors/tokenStore.ts");
  const health = store.slice(store.indexOf("export async function checkStorageHealth"), store.indexOf("/** Alias used by storage-health"));
  assert.match(health, /process\.env\.NODE_ENV === "production"/);
  assert.match(health, /reason: "no_supabase"/);
  assert.match(health, /mode: "memory"/);
});

test("production connector token storage never reads or writes the ephemeral memory fallback", async () => {
  const store = await source("src/lib/connectors/tokenStore.ts");
  const save = store.slice(store.indexOf("export async function saveConnection"), store.indexOf("export async function loadConnection"));
  const load = store.slice(store.indexOf("export async function loadConnection"), store.indexOf("/** Alias used by notionAuth"));
  const all = store.slice(store.indexOf("export async function loadAllConnectionsForUser"), store.indexOf("export async function deleteConnection"));
  assert.match(save, /NODE_ENV === "production"[\s\S]*?Secure connection storage is unavailable/);
  assert.match(load, /NODE_ENV === "production"\) return null/);
  assert.match(all, /!admin && process\.env\.NODE_ENV !== "production"/);
});

test("AI chat API bounds messages, context, image payloads, and request size before provider calls", async () => {
  const route = await source("src/app/api/chat/route.ts");
  assert.match(route, /MAX_BODY_BYTES/);
  assert.match(route, /MAX_MESSAGES/);
  assert.match(route, /MAX_MESSAGE_CHARS/);
  assert.match(route, /imageDataUrl\.length > 8 \* 1024 \* 1024/);
  assert.match(route, /safeMemories\.length > 30/);
  assert.match(route, /websiteContent\.length > 4000/);
});

test("employee chat API bounds persisted message batches and request size", async () => {
  const route = await source("src/app/api/employee-chat/route.ts");
  assert.match(route, /2 \* 1024 \* 1024/);
  assert.match(route, /messages\.length > 200/);
  assert.match(route, /m\.content\.length > 8000/);
  assert.match(route, /m\.thinking\.length > 20/);
});

test("mission queue validates workload and allocates mission IDs server-side", async () => {
  const route = await source("src/app/api/missions/queue/route.ts");
  assert.match(route, /randomUUID/);
  assert.match(route, /const id = randomUUID\(\)/);
  assert.doesNotMatch(route, /\bid,\s*title,/);
  assert.match(route, /goal\.length > 2000/);
  assert.match(route, /declaredLength > 64 \* 1024/);
  assert.match(route, /plan\.length > 30/);
  assert.match(route, /\["once", "daily", "weekly", "monthly"\]/);
  assert.match(route, /id,\s*queued: runNow/);
});

test("Nexa chat bounds user messages and history before calling AI providers", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  assert.match(route, /64 \* 1024/);
  assert.match(route, /message\.length > 4000/);
  assert.match(route, /body\.history\.length > 20/);
  assert.match(route, /body\.agentNames\.length > 30/);
});

test("app read endpoint is owner-authenticated and bounds discovery input", async () => {
  const route = await source("src/app/api/nexa/read-app/route.ts");
  assert.match(route, /requireAuthUser\(req\)/);
  assert.match(route, /16 \* 1024/);
  assert.match(route, /message\.length > 500/);
  assert.match(route, /listUserAccounts\(userId\)/);
  assert.match(route, /connectedAccountId: match\.id/);
});

test("approval endpoint validates bounded request bodies before owner-scoped approval", async () => {
  const route = await source("src/app/api/nexa/approve-step/route.ts");
  assert.match(route, /8 \* 1024/);
  assert.match(route, /typeof body\.taskId === "string"/);
  assert.match(route, /approveTaskStep/);
  assert.match(route, /userId: auth\.userId/);
});

test("billing webhook rejects oversized payloads before signature parsing", async () => {
  const route = await source("src/app/api/billing/webhook/route.ts");
  assert.match(route, /declaredLength > 256 \* 1024/);
  assert.match(route, /rawBody\.length > 256 \* 1024/);
  assert.match(route, /verifyDodoWebhookSignature/);
});

test("agent builder bounds message count, message size, and existing employee payload", async () => {
  const route = await source("src/app/api/agent-builder/route.ts");
  assert.match(route, /128 \* 1024/);
  assert.match(route, /messages\.length > 30/);
  assert.match(route, /m\.content\.length > 6000/);
  assert.match(route, /JSON\.stringify\(existingAgent\)\.length > 20000/);
});

test("mission and queue tables have a reproducible owner-scoped schema migration", async () => {
  const migration = await source("supabase/migrations/20261210103210_restore_missions_and_job_queue_schema.sql");
  assert.match(migration, /create table if not exists public\.missions/);
  assert.match(migration, /create table if not exists public\.job_queue/);
  assert.match(migration, /job_queue_mission_id_idx/);
  assert.match(migration, /job_queue_user_id_idx/);
  assert.match(migration, /using \(\(select auth\.uid\(\)\) = user_id\)/);
});

test("newly created accounts cannot use the existing-account password activation path", async () => {
  const route = await source("src/app/api/auth/ensure-confirmed/route.ts");
  assert.match(route, /createdAt >= EXISTING_ACCOUNT_CUTOFF/);
  assert.match(route, /needsEmailConfirmation:\s*true/);
  assert.match(route, /verify your email using the link sent to your inbox/i);
  const signup = await source("src/app/signup/page.tsx");
  assert.match(signup, /if \(result\.needsConfirmation\)/);
  assert.match(signup, /setAwaitingConfirm\(true\)/);
});

test("mission planning and execution validate request shape and size before AI research", async () => {
  for (const path of ["src/app/api/missions/execute/route.ts", "src/app/api/missions/plan/route.ts"]) {
    const route = await source(path);
    assert.match(route, /16 \* 1024/);
    assert.match(route, /Array\.isArray\(body\)/);
    assert.match(route, /goal\.length > 2000/);
  }
});

test("provider execution endpoints bound request size and retain approval enforcement", async () => {
  for (const path of [
    "src/app/api/connections/notion/execute/route.ts",
    "src/app/api/connections/slack/execute/route.ts",
    "src/app/api/connections/buffer/execute/route.ts",
    "src/app/api/connections/ideogram/execute/route.ts",
  ]) {
    const route = await source(path);
    assert.match(route, /64 \* 1024/);
    assert.match(route, /req\.text\(\)/);
    assert.match(route, /TextEncoder/);
    assert.match(route, /requiresApprovedTaskExecution/);
    assert.match(route, /requireAuthUser/);
  }
});

test("team creation validates bounded team metadata and owner-owned employee memberships", async () => {
  const route = await source("src/app/api/nexa/teams/route.ts");
  assert.match(route, /64 \* 1024/);
  assert.match(route, /members\.length > 20/);
  assert.match(route, /name\.length > 120/);
  assert.match(route, /\.eq\("owner_user_id", userId\)/);
  assert.match(route, /\.eq\("user_id", userId\)/);
});

test("team task assignment validates bounded input and owner membership", async () => {
  const route = await source("src/app/api/nexa/teams/tasks/route.ts");
  assert.match(route, /16 \* 1024/);
  assert.match(route, /title\.length > 200/);
  assert.match(route, /\.eq\("user_id", userId\)/);
  assert.match(route, /\.eq\("employee_id", employeeId\)/);
});

test("web search and support endpoints reject oversized or malformed payloads", async () => {
  const search = await source("src/app/api/tools/web-search/route.ts");
  const support = await source("src/app/api/support/route.ts");
  assert.match(search, /8 \* 1024/);
  assert.match(search, /req\.text\(\)/);
  assert.match(search, /TextEncoder/);
  assert.match(search, /typeof body\.query === "string"/);
  assert.match(support, /16 \* 1024/);
  assert.match(support, /req\.text\(\)/);
  assert.match(support, /TextEncoder/);
  assert.match(support, /typeof body\.subject === "string"/);
  assert.match(support, /auth\.userId/);
});

test("production layout does not depend on a remote Google font for rounded labels", async () => {
  const layout = await source("src/app/layout.tsx");
  const css = await source("src/app/globals.css");
  assert.doesNotMatch(layout, /Fredoka/);
  assert.match(css, /--font-lego:\s*"Trebuchet MS"/);
});

test("employee create and update endpoints bound request size, step count and nested config", async () => {
  const create = await source("src/app/api/agents/route.ts");
  const update = await source("src/app/api/agents/[id]/route.ts");
  for (const route of [create, update]) {
    assert.match(route, /128 \* 1024/);
    assert.match(route, /length > 30/);
    assert.match(route, /JSON\.stringify\(s\.config \|\| \{\}\)\.length > 8000/);
    assert.match(route, /schedule\)\.length > 2000/);
  }
});

test("legacy connected-app execution and key approval endpoints bound input payloads", async () => {
  const composio = await source("src/app/api/composio/execute/route.ts");
  const composioConnect = await source("src/app/api/composio/connect/route.ts");
  const composioDisconnect = await source("src/app/api/composio/disconnect/route.ts");
  const ideogram = await source("src/app/api/connections/ideogram/connect/route.ts");
  const mcp = await source("src/app/api/connections/mcp/approve/route.ts");
  assert.match(composio, /64 \* 1024/);
  assert.match(composio, /req\.text\(\)/);
  assert.match(composio, /TextEncoder/);
  for (const route of [composioConnect, composioDisconnect]) {
    assert.match(route, /8 \* 1024/);
    assert.match(route, /req\.text\(\)/);
    assert.match(route, /TextEncoder/);
  }
  assert.match(composio, /JSON\.stringify\(args\)\.length > 48 \* 1024/);
  assert.match(composio, /isWriteToolSlug\(toolSlug\)/);
  assert.match(ideogram, /apiKey\.length > 2000/);
  assert.match(mcp, /32 \* 1024/);
  assert.match(mcp, /assertUserIdMatch/);
});
