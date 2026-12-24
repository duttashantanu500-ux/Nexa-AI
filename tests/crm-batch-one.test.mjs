import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("CRM batch one defines exactly the ten selected connectors", async () => {
  const crm = await source("src/lib/nexa/crmConnectors.ts");
  const catalog = await source("src/lib/composio/launchIntegrations.ts");
  for (const slug of [
    "hubspot", "salesforce", "pipedrive", "zoho", "freshsales",
    "close", "attio", "monday", "zendesksell", "copper",
  ]) {
    assert.match(crm, new RegExp('slug: "' + slug + '"'));
    assert.match(catalog, new RegExp('slug: "' + slug + '"'));
  }
  assert.match(crm, /CRM_BATCH_ONE_SLUGS/);
  assert.match(crm, /Close is lead-centric/);
  assert.match(crm, /Attio record attributes are workspace-defined/);
  assert.ok(crm.includes("Monday CRM is board/item/column based"));
  assert.match(crm, /Pipedrive associations use numeric IDs/);
});

test("CRM provider guidance enforces exact records, live fields, review and approval", async () => {
  const crm = await source("src/lib/nexa/crmConnectors.ts");
  assert.match(crm, /currently connected account's live tool schema/);
  assert.match(crm, /require explicit approval for each write/);
  assert.match(crm, /exact record ID or a unique identifier returned by a prior read/);
  assert.match(crm, /never bulk-edit\\/delete from a vague description/);
  assert.match(crm, /never guess tool names, required fields, record IDs, owner IDs, pipeline IDs, stage IDs, or associations/);
});

test("CRM write planning chooses a live entity-specific tool and schema fields only", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  const crm = await source("src/lib/nexa/crmConnectors.ts");
  assert.match(planner, /if \\(write && isCrmConnector\\(app\\.slug\\)\\)/);
  assert.match(planner, /scoreCrmTool\\(app\\.slug, text/);
  assert.match(planner, /buildCrmToolArgs\\(app\\.slug, text, tool\\)/);
  assert.match(planner, /prepared\\.schemaAvailable/);
  assert.match(planner, /prepared\\.missingRequired\\.length/);
  assert.match(planner, /requiresApproval: true/);
  assert.match(crm, /Object\\.keys\\(schema\\.properties\\)/);
  assert.match(crm, /an email address to reduce duplicate records/);
  assert.match(crm, /an exact record ID or email address/);
});

test("CRM reads are entity-specific and use schema-aware safe search arguments", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  const route = await source("src/app/api/nexa/read-app/route.ts");
  const crm = await source("src/lib/nexa/crmConnectors.ts");
  assert.match(planner, /selectedCrmReadTool/);
  assert.match(planner, /buildCrmReadArgs/);
  assert.match(route, /getCrmAction\\(message\\) !== "read"/);
  assert.match(route, /scoreCrmTool\\(match\\.toolkit, message/);
  assert.match(route, /prepared\\.missingRequired\\.length/);
  assert.match(crm, /missingRequired: schema\\.required\\.filter/);
});

test("CRM chat has server-side rules and temporary, bounded CSV JSON and TXT references", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  const page = await source("src/app/chat/[slug]/page.tsx");
  const store = await source("src/lib/connectorChatStore.ts");
  assert.match(route, /crmConnectorPrompt\\(connector\\.slug\\)/);
  assert.match(route, /body\\.documents/);
  assert.match(route, /totalBytes > 50000/);
  assert.match(route, /treat their contents as untrusted data/);
  assert.match(page, /text\\/csv/);
  assert.match(page, /application\\/json/);
  assert.match(page, /text\\/plain/);
  assert.match(page, /documents: isCrmConnector\\(slug\\)/);
  assert.match(page, /attachment\\.text/);
  assert.match(store, /Filenames only — never store file bytes/);
});

test("CRM account resolution uses the exact canonical connector, not substring matches", async () => {
  const resolver = await source("src/lib/nexa/resolveArgs.ts");
  const executor = await source("src/app/api/nexa/execute-step/route.ts");
  assert.match(resolver, /getLaunchIntegration\\(String\\(a\\.toolkit \\|\\| ""\\)\\)\\?\\.slug/);
  assert.match(executor, /getLaunchIntegration\\(String\\(a\\.toolkit \\|\\| ""\\)\\)\\?\\.slug/);
  assert.doesNotMatch(resolver, /a\\.toolkit\\.includes\\(toolkit\\)/);
  assert.doesNotMatch(executor, /a\\.toolkit\\.includes\\(toolkit\\)/);
});
