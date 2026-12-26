import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("productivity batch five defines the ten catalogue connectors", async () => {
  const productivity = await source("src/lib/nexa/productivityConnectors.ts");
  const catalog = await source("src/lib/composio/launchIntegrations.ts");
  for (const slug of [
    "gmail", "googlecalendar", "googledrive", "googlesheets", "googledocs",
    "outlook", "onedrive", "notion", "slack", "airtable",
  ]) {
    assert.ok(productivity.includes('slug: "' + slug + '"'), slug + " productivity profile missing");
    assert.ok(catalog.includes('slug: "' + slug + '"'), slug + " catalogue connector missing");
  }
  assert.ok(productivity.includes("PRODUCTIVITY_BATCH_FIVE_SLUGS"));
});

test("productivity provider rules distinguish email, calendar, file, document, messaging and record models", async () => {
  const productivity = await source("src/lib/nexa/productivityConnectors.ts");
  assert.ok(productivity.includes("exact recipient email addresses, subject and body"));
  assert.ok(productivity.includes("start/end date-time with timezone"));
  assert.ok(productivity.includes("Never create public links"));
  assert.ok(productivity.includes("exact spreadsheet, sheet and cell range"));
  assert.ok(productivity.includes("exact channel or existing thread"));
  assert.ok(productivity.includes("exact base, table and record IDs"));
});

test("productivity intent keeps drafts in chat and distinguishes email from Slack messages", async () => {
  const productivity = await source("src/lib/nexa/productivityConnectors.ts");
  assert.ok(productivity.includes("if (!explicitExternal &&"));
  assert.ok(productivity.includes('return "send"'));
  assert.ok(productivity.includes('return "message"'));
  assert.ok(productivity.includes('return "schedule"'));
  assert.ok(productivity.includes('return "share"'));
  assert.ok(productivity.includes('return "delete"'));
});

test("productivity action arguments use live schema fields and exact recipients, times, ranges and IDs", async () => {
  const productivity = await source("src/lib/nexa/productivityConnectors.ts");
  assert.ok(productivity.includes("Object.keys(schema.properties)"));
  assert.ok(productivity.includes("schema.required.filter"));
  assert.ok(productivity.includes("the exact recipient email address"));
  assert.ok(productivity.includes("exact start and end date-times"));
  assert.ok(productivity.includes("the event timezone"));
  assert.ok(productivity.includes("the exact resource ID to delete"));
  assert.ok(productivity.includes("bulk operations are not supported"));
});

test("productivity writes are planned with explicit approval and a preview", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  assert.ok(planner.includes("if (write && isProductivityConnector(app.slug))"));
  assert.ok(planner.includes("scoreProductivityTool(app.slug, text, b)"));
  assert.ok(planner.includes("buildProductivityToolArgs(text, tool)"));
  assert.ok(planner.includes("requiresApproval: true"));
  assert.ok(planner.includes("Productivity action preview:"));
});

test("productivity chats enforce server rules and bounded temporary references", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  const page = await source("src/app/chat/[slug]/page.tsx");
  assert.ok(route.includes("productivityConnectorPrompt(connector.slug)"));
  assert.ok(route.includes("isProductivityConnector(connector.slug)"));
  assert.ok(route.includes("Reference text files are supported in CRM, AI"));
  assert.ok(page.includes("productivityConnectorPrompt(slug)"));
  assert.ok(page.includes("isProductivityText"));
  assert.ok(page.includes("documents: (isCrmConnector(slug)"));
  assert.ok(page.includes("isCustomerSupportConnector(slug)"));
});

test("productivity reads are safe and task status follows verified provider results", async () => {
  const read = await source("src/app/api/nexa/read-app/route.ts");
  const exec = await source("src/app/api/nexa/execute-step/route.ts");
  assert.ok(read.includes("if (isProductivityConnector(match.toolkit))"));
  assert.ok(read.includes("Productivity sends, messages, events, file/page/record changes and sharing"));
  assert.ok(exec.includes("isProductivityConnector(toolkit)"));
});

test("productivity draft-reply requests are not treated as sends", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/productivityConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  assert.equal(loaded.getProductivityAction("draft a reply to this email"), "unknown");
  assert.equal(loaded.getProductivityAction("write an email reply"), "unknown");
  assert.notEqual(loaded.getProductivityAction("send a reply to this email"), "unknown");
});


test("productivity chat messages require exact channel IDs rather than display names", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/productivityConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    channel_id: { type: "string" }, text: { type: "string" },
  }, required: [] } };
  const displayName = loaded.buildProductivityToolArgs(
    "send Slack message channel: General body: hello team",
    tool,
  );
  assert.ok(displayName.missingRequired.some((item) => item.includes("exact Slack channel or recipient ID")));
  assert.equal(displayName.args.channel_id, undefined);
  const exactId = loaded.buildProductivityToolArgs(
    "send Slack message channel id: C123ABC body: hello team",
    tool,
  );
  assert.equal(exactId.args.channel_id, "C123ABC");
  assert.equal(exactId.missingRequired.length, 0);
});
