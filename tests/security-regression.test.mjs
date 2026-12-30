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
  assert.match(store, /if \(!admin\) for \(const \[k, ciphertext\] of memory\.entries\(\)\)/);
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
  assert.match(route, /isFullyConnected\(a\.status, a\.isDisabled\)/);
  assert.doesNotMatch(route, /ACTIVE\|CONNECTED\|SUCCESS/);
  assert.match(route, /matchingAccounts\.find\(\(account\) => account\.id === connectedAccountId\)/);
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


test("AI chat provider model identifiers are configurable through environment variables", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  assert.match(route, /process\.env\.GEMINI_MODEL\s*\|\|/);
  assert.match(route, /process\.env\.GROQ_MODEL\s*\|\|/);
  assert.match(route, /process\.env\.OPENROUTER_MODEL\s*\|\|/);
  assert.match(route, /process\.env\.OPENAI_MODEL\s*\|\|/);
  assert.match(route, /model:\s*process\.env\.GROQ_MODEL/);
  assert.match(route, /model:\s*process\.env\.OPENROUTER_MODEL/);
  assert.match(route, /model:\s*process\.env\.OPENAI_MODEL/);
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
  assert.match(executor, /syncLinkedTeamTask\(\{ taskId, userId: auth\.userId/);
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


test("employee builder confirms server persistence before changing the local employee", async () => {
  const builder = await source("src/components/EmployeeBuilderChat.tsx");
  assert.match(builder, /const saved = await patchServerAgent\(agentId/);
  assert.match(builder, /if \(!saved\.ok\)[\s\S]*?throw new Error/);
  assert.match(builder, /Saved to your AI Team/);
  assert.ok(
    builder.indexOf("if (!saved.ok)") < builder.indexOf("updateAgent(agentId"),
    "local employee state must not be updated before the server confirms the save"
  );
});


test("employee chat history writes are serialized so older saves cannot overwrite newer messages", async () => {
  const store = await source("src/lib/agentBuilder/chatStore.ts");
  assert.match(store, /const chatSyncQueues = new Map<string, Promise<void>>\(\)/);
  assert.match(store, /const previous = chatSyncQueues\.get\(scopeId\) \|\| Promise\.resolve\(\)/);
  assert.match(store, /previous\.catch\(\(\) => undefined\)\.then\(async \(\) =>/);
  assert.match(store, /if \(chatSyncQueues\.get\(scopeId\) === pending\)/);
  assert.match(store, /if \(!res\.ok\)/);
});


test("main chat hiring request is consumed by the newly created employee builder", async () => {
  const workforce = await source("src/components/WorkforceChat.tsx");
  const builder = await source("src/components/EmployeeBuilderChat.tsx");
  assert.match(workforce, /sessionStorage\.setItem\(\`nexa_hire_hint:\$\{data\.id\}\`, text\)/);
  assert.doesNotMatch(workforce, /result\.hireHint/);
  assert.match(builder, /const hiringKey = \`nexa_hire_hint:\$\{agentId\}\`/);
  assert.match(builder, /sessionStorage\.getItem\(hiringKey\)/);
  assert.match(builder, /sessionStorage\.removeItem\(hiringKey\)/);
  assert.match(builder, /Configure this employee using my original hiring request/);
  assert.match(builder, /void sendTextRef\.current\([\s\S]*?hiringRequest/);
  assert.match(builder, /\}, \[ready, agentId\]\);/);
});


test("employee builder refreshes role and step context after parent hydration", async () => {
  const builder = await source("src/components/EmployeeBuilderChat.tsx");
  assert.match(builder, /Read the latest local employee on every render/);
  assert.match(builder, /const intentCtxBase: Omit<IntentContext, "connected"> = \(\(\) =>/);
  assert.doesNotMatch(builder, /const intentCtxBase = useMemo/);
});


test("production build does not depend on fetching Google Fonts", async () => {
  const layout = await source("src/app/layout.tsx");
  const css = await source("src/app/globals.css");
  assert.doesNotMatch(layout, /next\/font\/google/);
  assert.doesNotMatch(layout, /Geist_Mono|Fredoka|\bGeist\(/);
  assert.match(css, /--font-geist-sans:.*system-ui/);
  assert.match(css, /--font-geist-mono:.*monospace/);
});


test("employee chat sync associates employee-scoped history with its employee id", async () => {
  const store = await source("src/lib/agentBuilder/chatStore.ts");
  assert.match(store, /scopeId\.startsWith\("employee:"\)/);
  assert.match(store, /scopeId\.slice\("employee:"\.length\)/);
  assert.match(store, /agentId: employeeId/);
});


test("temporary employee chat read failures never masquerade as empty history or overwrite saved messages", async () => {
  const server = await source("src/lib/employeeChatServer.ts");
  const route = await source("src/app/api/employee-chat/route.ts");
  const store = await source("src/lib/agentBuilder/chatStore.ts");
  assert.match(server, /Promise<ChatMessageRow\[\] \| null>/);
  assert.match(server, /if \(error\)[\s\S]*?return null/);
  assert.match(server, /if \(msgs === null\) return false/);
  assert.match(server, /if \(existing === null\) return false/);
  assert.match(route, /if \(messages === null\)/);
  assert.match(route, /status: 503/);
  assert.match(route, /Your saved messages have not been changed/);
  assert.match(store, /if \(remote && remote\.length >= local\.length\)/);
  assert.match(store, /if \(local\.length && remote !== null && remote\.length < local\.length\)/);
});


test("employee chat hydration never syncs an unverified local cache over server history", async () => {
  const store = await source("src/lib/agentBuilder/chatStore.ts");
  const builder = await source("src/components/EmployeeBuilderChat.tsx");
  assert.match(store, /serverAvailable: remote !== null/);
  assert.match(store, /if \(syncToServer\) void syncBuilderChatToServer/);
  assert.match(builder, /skipInitialSaveScope\.current = scope/);
  assert.match(builder, /if \(skipInitialSaveScope\.current === scope\)/);
  assert.match(builder, /saveBuilderChat\(scope, lines, Boolean\(hydrated\?\.serverAvailable\)\)/);
  assert.match(builder, /const ready = hydrated\?\.scope === scope/);
  assert.match(builder, /let cancelled = false/);
});


test("AI employee builder uses current free Gemini models and never silently calls metered providers", async () => {
  const builder = await source("src/lib/agentBuilder/complete.ts");
  assert.match(builder, /const tryMeteredProviders = process\.env\.NEXA_TRY_ALL_PROVIDERS === "1"/);
  assert.match(builder, /const groqModel = getApiKey\("GROQ_MODEL"\)/);
  assert.match(builder, /if \(groqKey && groqModel\)/);
  assert.match(builder, /\["gemini-3\.8-flash", "gemini-3\.5-flash-lite"\]/);
  assert.match(builder, /configuredGeminiModel &&[\s\S]*?\["gemini-3\.8-flash", "gemini-3\.5-flash-lite"\]\.includes\(configuredGeminiModel\)/);
  assert.match(builder, /preferredGeminiModel/);
  assert.match(builder, /tryMeteredProviders \? getApiKey\("OPENAI_API_KEY"\) : null/);
  assert.match(builder, /tryMeteredProviders \? getApiKey\("DEEPSEEK_API_KEY"\) : null/);
  assert.match(builder, /tryMeteredProviders && openrouterModel/);
  assert.doesNotMatch(builder, /gemini-2\.0-flash|gemini-2\.5-flash|llama-3\.1-8b-instant|llama-3\.3-70b-versatile/);
});


test("legacy AI router uses free Gemini defaults and explicitly gates metered providers", async () => {
  const router = await source("src/lib/ai.ts");
  assert.match(router, /DEFAULT_GEMINI_MODELS = \["gemini-3\.8-flash", "gemini-3\.5-flash-lite"\]/);
  assert.match(router, /DEFAULT_GEMINI_MODELS\.includes\(configuredGeminiModel\)/);
  assert.match(router, /tryMeteredProviders = process\.env\.NEXA_TRY_ALL_PROVIDERS === "1"/);
  assert.match(router, /const groqModel = getApiKey\("GROQ_MODEL"\)/);
  assert.match(router, /if \(!groqKey \|\| !groqModel \|\| hasImage\)/);
  assert.match(router, /tryMeteredProviders \? getApiKey\("DEEPSEEK_API_KEY"\) : null/);
  assert.match(router, /tryMeteredProviders && openrouterModel/);
  assert.doesNotMatch(router, /gemini-2\.5-flash|openai\/gpt-oss-20b|openai\/gpt-oss-120b/);
});

test("Gemini Google Search grounding is explicitly opt-in and no longer tries retired model IDs", async () => {
  const search = await source("src/lib/tools/webSearch.ts");
  assert.match(search, /NEXA_ENABLE_GEMINI_GROUNDING !== "1"/);
  assert.match(search, /GEMINI_SEARCH_MODEL/);
  assert.match(search, /configuredModel &&[\s\S]*?\["gemini-3\.8-flash", "gemini-3\.5-flash-lite"\]\.includes\(configuredModel\)/);
  assert.match(search, /\["gemini-3\.8-flash", "gemini-3\.5-flash-lite"\]/);
  assert.doesNotMatch(search, /gemini-2\.0-flash|gemini-2\.5-flash|gemini-1\.5-flash/);
});


test("workforce chat locks rapid duplicate submissions and always releases the lock", async () => {
  const workforce = await source("src/components/WorkforceChat.tsx");
  assert.match(workforce, /const sendLockRef = useRef\(false\)/);
  assert.match(workforce, /const navigationPendingRef = useRef\(false\)/);
  assert.match(workforce, /if \(!text \|\| busy \|\| sendLockRef\.current\) return/);
  assert.match(workforce, /sendLockRef\.current = true/);
  assert.match(workforce, /navigationPendingRef\.current = true/);
  assert.match(workforce, /if \(!navigationPendingRef\.current\) \{[\s\S]*?setBusy\(false\);[\s\S]*?sendLockRef\.current = false/);
});

test("employee builder chat locks rapid duplicate submissions and releases after completion", async () => {
  const employeeChat = await source("src/components/EmployeeBuilderChat.tsx");
  assert.match(employeeChat, /const sendLockRef = useRef\(false\)/);
  assert.match(employeeChat, /if \(!trimmed \|\| busy \|\| sendLockRef\.current\) return/);
  assert.match(employeeChat, /sendLockRef\.current = true/);
  assert.match(employeeChat, /finally \{[\s\S]*?setBusy\(false\);[\s\S]*?sendLockRef\.current = false/);
});


test("legacy employee chat rows remain readable by owner and scope even when agent_id is null", async () => {
  const server = await source("src/lib/employeeChatServer.ts");
  const loadStart = server.indexOf("export async function loadEmployeeChat(");
  const loadEnd = server.indexOf("\nexport async function saveEmployeeChat(", loadStart);
  assert.ok(loadStart >= 0 && loadEnd > loadStart, "employee chat loader should be present");
  const loader = server.slice(loadStart, loadEnd);
  assert.match(loader, /\.eq\("owner_user_id", userId\)/);
  assert.match(loader, /\.eq\("scope_id", scopeId\)/);
  assert.doesNotMatch(loader, /\.eq\("agent_id"/);
  assert.match(server, /agent_id: verifiedAgentId/);
});


test("the employee experience uses Activity wording instead of Work Board", async () => {
  const paths = [
    "src/app/layout.tsx",
    "src/app/home/page.tsx",
    "src/app/activity/page.tsx",
    "src/components/AppShell.tsx",
    "src/app/agents/[id]/page.tsx",
    "src/components/WorkforceChat.tsx",
    "src/lib/workforceIntent.ts",
    "src/lib/nexaBrain.ts",
    "src/app/page.tsx",
    "src/lib/blog/posts.ts",
    "src/app/api/nexa/chat/route.ts",
    "src/lib/agentBuilder/complete.ts",
  ];
  for (const path of paths) {
    const content = await source(path);
    assert.doesNotMatch(content, /work\\s+board/i, `${path} should not expose the retired label`);
  }
});

test("AI Team form controls use a mobile-safe font size to avoid Android focus zoom", async () => {
  const page = await source("src/app/agents/page.tsx");
  const css = await source("src/app/globals.css");
  assert.match(page, /className="agents-page /);
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*?\.agents-page input[\s\S]*?font-size: 16px/);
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

test("employee chat API authenticates, bounds raw payloads, and validates migration and message shapes", async () => {
  const route = await source("src/app/api/employee-chat/route.ts");
  assert.match(route, /requireAuthUser/);
  assert.match(route, /MAX_BODY_BYTES/);
  assert.match(route, /req\.text\(\)/);
  assert.match(route, /TextEncoder/);
  assert.match(route, /validScope\(input\.migrateFrom\)/);
  assert.match(route, /input\.migrateFrom === input\.migrateTo/);
  assert.match(route, /validMessages\(input\.messages\)/);
  assert.match(route, /MAX_MESSAGES/);
  assert.match(route, /MAX_MESSAGE_LENGTH/);
  assert.match(route, /MAX_THINKING_ITEMS/);
  assert.match(route, /typeof item[.]content !== "string"/);
  assert.match(route, /status: 413/);
  assert.match(route, /status: 400/);
});


test("employee chat persistence derives and verifies employee ownership from its scope", async () => {
  const server = await source("src/lib/employeeChatServer.ts");
  assert.match(server, /params\.scopeId\.startsWith\("employee:"\)/);
  assert.match(server, /params\.scopeId\.slice\("employee:"\.length\)/);
  assert.match(server, /\.eq\("id", scopedAgentId\)/);
  assert.match(server, /\.eq\("owner_user_id", params\.userId\)/);
  assert.match(server, /params\.agentId !== scopedAgentId/);
  assert.match(server, /agent_id: verifiedAgentId/);
});

test("Composio catalogue discovery searches and paginates instead of truncating at the first 40 tools", async () => {
  const discovery = await source("src/lib/nexa/capabilityDiscovery.ts");
  const client = await source("src/lib/composio/client.ts");
  assert.match(discovery, /limit=1000/);
  assert.match(discovery, /toolkit_versions=latest/);
  assert.match(discovery, /query=/);
  assert.match(discovery, /next_cursor/);
  assert.match(discovery, /fetchCatalogItems/);
  assert.match(client, /version: "latest"/);
});

test("Composio execution resolves unfamiliar toolkit names from canonical tool metadata", async () => {
  const route = await source("src/app/api/composio/execute/route.ts");
  assert.match(route, /composioFetch/);
  assert.match(route, /metadata\.data\?\.toolkit\?\.slug/);
  assert.match(route, /canonicalToolkit/);
});

test("main AI chat hands the original hiring request to the matching employee builder", async () => {
  const workforce = await source("src/components/WorkforceChat.tsx");
  const builder = await source("src/components/EmployeeBuilderChat.tsx");
  assert.match(workforce, /nexa_hire_hint:/);
  assert.match(workforce, /router\.push/);
  assert.match(builder, /nexa_hire_hint:/);
  assert.match(builder, /Configure this employee using my original hiring request/);
});

test("execution planning keeps live-discovered Composio apps when no toolkit hint matches", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  assert.match(planner, /if \(hints\.length === 0\)[\s\S]*?discoverAppsForIntent\(text, Array\.from\(connected\)\)/);
  assert.match(planner, /apps = \(hints\.length[\s\S]*?: apps/);
  assert.match(planner, /discoverAppsForIntent/);
});

test("Composio execution selects only an exact canonical toolkit account match", async () => {
  const route = await source("src/app/api/composio/execute/route.ts");
  assert.match(route, /const canonicalToolkit = String/);
  assert.match(route, /if \(!metadata\.ok \|\| !canonicalToolkit\)/);
  assert.match(route, /accountToolkit === resolvedToolkit/);
  assert.match(route, /Boolean\(accountToolkit\)/);
  assert.doesNotMatch(route, /at\.includes\(hint\) \|\| hint\.includes\(at\)/);
});


test("Composio execution validates a supplied account against the canonical toolkit", async () => {
  const route = await source("src/app/api/composio/execute/route.ts");
  const metadataIndex = route.indexOf('const metadata = await composioFetch');
  const suppliedAccountIndex = route.indexOf('if (connectedAccountId)');
  assert.ok(metadataIndex >= 0 && suppliedAccountIndex > metadataIndex);
  const selection = route.slice(metadataIndex, route.indexOf("const result = await executeComposioTool"));
  assert.match(selection, /const matchingAccounts = active\.filter/);
  assert.match(selection, /accountToolkit === resolvedToolkit/);
  assert.match(selection, /matchingAccounts\.find\(\(account\) => account\.id === connectedAccountId\)/);
  assert.match(selection, /status: 403/);
});

test("Nexa Connections exposes only the curated 100-app launch catalogue", async () => {
  const catalogue = await source("src/lib/composio/launchIntegrations.ts");
  const page = await source("src/app/connections/page.tsx");
  const entries = catalogue.match(/\{ slug: "/g) || [];
  assert.equal(entries.length, 100);
  assert.match(page, /LAUNCH_INTEGRATIONS/);
  assert.match(page, /normalizeLaunchSlug/);
  assert.match(page, /launchCategory/);
  const slugs = [...catalogue.matchAll(/\{ slug: "([^"]+)"/g)].map((match) => match[1].toLowerCase());
  assert.equal(slugs.length, 100);
  assert.equal(new Set(slugs).size, 100, "launch catalogue slugs must be unique");
  assert.equal(slugs.some((slug) => ["stripe", "razorpay", "paypal", "square", "banking", "bank", "payment", "dodo_payments"].includes(slug)), false);
  for (const slug of ["agilecrm", "hubspot", "linkedin_ads", "semrush", "ahrefs"]) assert.ok(slugs.includes(slug), slug + " must be in the curated catalogue");
});

test("Composio connect flow redirects only to its official hosted Connect Link", async () => {
  const route = await source("src/app/api/composio/connect/route.ts");
  assert.match(route, /obj\.redirect_url \|\| obj\.redirectUrl/);
  assert.match(route, /parsed\.hostname === "connect\.composio\.dev"/);
  assert.match(route, /parsed\.pathname\.startsWith\("\/link\/"\)/);
  assert.match(route, /parsed\.protocol === "https:"/);
  assert.doesNotMatch(route, /const initiatedBodies =/);
  assert.match(route, /connected_accounts\/link/);
  assert.match(route, /"semrush"/);
  assert.match(route, /"ahrefs"/);
  assert.match(route, /CUSTOM_OAUTH_TOOLKITS = new Set\(\["linkedin_ads"\]\)/);
  assert.match(route, /needsCustomOAuth: true/);
  assert.match(route, /API keys are not a supported fallback/);
  assert.match(route, /const preferred = listed\.find/);
  assert.match(route, /API_KEY\|BEARER\|BASIC/);
});


test("AI app discovery is restricted to the 100 curated launch integrations", async () => {
  const discovery = await source("src/lib/nexa/capabilityDiscovery.ts");
  const brain = await source("src/lib/nexaBrain.ts");
  assert.match(discovery, /getLaunchIntegration/);
  assert.match(discovery, /if \(!slug \|\| !launchItem \|\| bySlug\.has\(slug\)\) continue/);
  assert.match(brain, /only the 100 selected launch apps/);
});


test("legacy connector execution endpoints bound JSON payloads and use exact active-account status", async () => {
  const helper = await source("src/lib/readBoundedJson.ts");
  assert.match(helper, /request\.text\(\)/);
  assert.match(helper, /TextEncoder\(\)\.encode\(raw\)\.byteLength > maxBytes/);
  assert.match(helper, /Array\.isArray\(parsed\)/);
  const composio = await source("src/app/api/composio/execute/route.ts");
  assert.match(composio, /readBoundedJsonObject\(req, 64 \* 1024\)/);
  assert.match(composio, /isFullyConnected\(a\.status, a\.isDisabled\)/);
  assert.doesNotMatch(composio, /ACTIVE\|CONNECTED\|SUCCESS/);
  for (const path of [
    "src/app/api/connections/buffer/execute/route.ts",
    "src/app/api/connections/ideogram/execute/route.ts",
    "src/app/api/connections/notion/execute/route.ts",
    "src/app/api/connections/slack/execute/route.ts",
    "src/app/api/workflows/run/route.ts",
  ]) {
    const route = await source(path);
    assert.match(route, /readBoundedJsonObject\(req/);
  }
  const mcpDisconnect = await source("src/app/api/connections/mcp/disconnect/route.ts");
  const liveOptions = await source("src/app/api/connections/live-options/route.ts");
  assert.doesNotMatch(mcpDisconnect, /req\.json\(\)|readBoundedJsonObject/);
  assert.doesNotMatch(liveOptions, /req\.json\(\)|readBoundedJsonObject/);
  const queue = await source("src/app/api/missions/queue/route.ts");
  assert.match(queue, /validCadences: ScheduleCadence\[\]/);
});


test("MCP, mission and connection-management endpoints use bounded JSON parsing", async () => {
  const helper = await source("src/lib/readBoundedJson.ts");
  assert.match(helper, /maxBytes = 32 \* 1024/);
  for (const path of [
    "src/app/api/connections/mcp/execute/route.ts",
    "src/app/api/connections/mcp/approve/route.ts",
    "src/app/api/missions/plan/route.ts",
    "src/app/api/missions/execute/route.ts",
    "src/app/api/missions/queue/route.ts",
    "src/app/api/composio/connect/route.ts",
    "src/app/api/composio/disconnect/route.ts",
  ]) {
    const route = await source(path);
    assert.match(route, /readBoundedJsonObject\(req/);
  }
});
