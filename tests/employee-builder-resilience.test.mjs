import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("employee builder bounds provider attempts so outages reach local fallback promptly", async () => {
  const client = await source("src/lib/agentBuilder/modelClients.ts");
  const builder = await source("src/lib/agentBuilder/complete.ts");
  assert.match(client, /timeoutMs\?: number/);
  assert.match(client, /const timeoutMs = params\.timeoutMs \?\? 45_000/);
  assert.match(client, /params\.timeoutMs \|\| 28000/);
  assert.match(client, /params\.timeoutMs \|\| 45000/);
  assert.match(builder, /timeoutMs: 9000/);
  assert.match(builder, /timeoutMs: 12000/);
  assert.ok(builder.includes('localFallbackProposal(lastUser?.content || ""'));
});


test("employee builder connection cache is user-scoped and excludes inactive or disabled accounts", async () => {
  const builder = await source("src/components/EmployeeBuilderChat.tsx");
  assert.match(builder, /userId: string; map: Record<string, boolean>/);
  assert.match(builder, /connectedCache\.userId === uid/);
  assert.match(builder, /\^\(ACTIVE\|CONNECTED\|SUCCESS\|ENABLED\)\$/);
  assert.match(builder, /!a\.isDisabled/);
  assert.doesNotMatch(builder, /if \(\/ACTIVE\|CONNECTED\|SUCCESS\|ENABLED\/i\.test\(a\.status\)\)/);
});


test("employee builder and employee save endpoints bound and validate JSON request bodies", async () => {
  const builder = await source("src/app/api/agent-builder/route.ts");
  const create = await source("src/app/api/agents/route.ts");
  const update = await source("src/app/api/agents/[id]/route.ts");
  assert.match(builder, /maxBodyBytes = 64 \* 1024/);
  assert.match(builder, /m\.content\.trim\(\)\.slice\(0, 4_000\)/);
  assert.match(create, /maxBodyBytes = 256 \* 1024/);
  assert.match(create, /steps\.length > 100/);
  assert.match(create, /name\.length > 120/);
  assert.match(update, /maxBodyBytes = 256 \* 1024/);
  assert.match(update, /body\.steps\.length > 100/);
});


test("employee save APIs reject malformed step entries before database persistence", async () => {
  const create = await source("src/app/api/agents/route.ts");
  const update = await source("src/app/api/agents/[id]/route.ts");
  assert.match(create, /steps\.some\(\(step\) => !step \|\| typeof step !== "object" \|\| Array\.isArray\(step\)\)/);
  assert.match(update, /body\.steps\.some\(\(step\) => !step \|\| typeof step !== "object" \|\| Array\.isArray\(step\)\)/);
});


test("employee builder live target lookups have bounded provider timeouts", async () => {
  const client = await source("src/lib/composio/client.ts");
  const accounts = await source("src/lib/composio/accounts.ts");
  const live = await source("src/lib/agentBuilder/liveAccountOptions.ts");
  assert.match(client, /timeoutMs = 12_000/);
  assert.match(client, /AbortSignal\.timeout\(timeoutMs\)/);
  assert.match(client, /timeoutMs\?: number/);
  assert.match(client, /const timeoutMs = params\\.timeoutMs \\?\\? 45_000/);
  assert.match(accounts, /timeoutMs = 12_000/);
  assert.match(accounts, /undefined, timeoutMs/);
  assert.match(live, /listUserAccounts\(userId, 6_000\)/);
  assert.match(live, /timeoutMs: 6_000/);
});
