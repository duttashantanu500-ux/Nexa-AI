import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("marketing batch seven defines the ten catalogue connectors", async () => {
  const marketing = await source("src/lib/nexa/marketingConnectors.ts");
  const catalog = await source("src/lib/composio/launchIntegrations.ts");
  for (const slug of [
    "mailchimp", "brevo", "klaviyo", "activecampaign", "customerio",
    "kit", "googleads", "metaads", "googleanalytics", "googlesearchconsole",
  ]) {
    assert.ok(marketing.includes('slug: "' + slug + '"'), slug + " marketing profile missing");
    assert.ok(catalog.includes('slug: "' + slug + '"'), slug + " catalogue connector missing");
  }
  assert.ok(marketing.includes('aliases: ["convertkit"]'));
  assert.ok(marketing.includes("MARKETING_BATCH_SEVEN_SLUGS"));
});

test("marketing provider rules protect consent, suppression, spend and analytics settings", async () => {
  const marketing = await source("src/lib/nexa/marketingConnectors.ts");
  assert.ok(marketing.includes("confirmed opt-in and suppression-list checks"));
  assert.ok(marketing.includes("Never increase spend"));
  assert.ok(marketing.includes("Google Analytics is read-only"));
  assert.ok(marketing.includes("sitemap submission is the only supported write"));
  assert.ok(marketing.toLowerCase().includes("never bypass consent, unsubscribe, ad policy"));
});

test("marketing intent distinguishes drafts, sends, budget changes, pauses and sitemap submission", async () => {
  const marketing = await source("src/lib/nexa/marketingConnectors.ts");
  assert.ok(marketing.includes("if (!explicit &&"));
  assert.ok(marketing.includes('return "send_campaign"'));
  assert.ok(marketing.includes('return "budget"'));
  assert.ok(marketing.includes('return "pause"'));
  assert.ok(marketing.includes('return "submit"'));
  assert.ok(marketing.includes('return "read"'));
});

test("marketing action arguments require exact audiences, consent, budgets and sitemap URLs", async () => {
  const marketing = await source("src/lib/nexa/marketingConnectors.ts");
  assert.ok(marketing.includes("Object.keys(schema.properties)"));
  assert.ok(marketing.includes("schema.required.filter"));
  assert.ok(marketing.includes("provider-verified opt-in status for the exact audience"));
  assert.ok(marketing.includes("provider-verified suppression/unsubscribe status for the exact audience"));
  assert.ok(marketing.includes("User-authored prompt text is never evidence of provider-side consent"));
  assert.ok(marketing.includes("an exact initial budget amount, currency and daily/lifetime period"));
  assert.ok(marketing.includes("the exact sitemap URL"));
  assert.ok(marketing.includes("the exact campaign/ad/account/contact/property ID to change"));
});

test("marketing writes are approval-gated and Google Analytics/Search Console restrictions are enforced", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  assert.ok(planner.includes("if (write && isMarketingConnector(app.slug))"));
  assert.ok(planner.includes("scoreMarketingTool(app.slug, text, b)"));
  assert.ok(planner.includes("buildMarketingToolArgs(text, tool, app.slug)"));
  assert.ok(planner.includes("requiresApproval: true"));
  assert.ok(planner.includes("Marketing action preview:"));
  assert.ok(planner.includes("Google Analytics is read-only in this workflow"));
  assert.ok(planner.includes("Google Search Console supports read-only inspection"));
});

test("marketing chats enforce server rules and temporary references", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  const page = await source("src/app/chat/[slug]/page.tsx");
  assert.ok(route.includes("marketingConnectorPrompt(connector.slug)"));
  assert.ok(route.includes("isMarketingConnector(connector.slug)"));
  assert.ok(route.includes("Reference text files are supported in CRM, AI"));
  assert.ok(page.includes("marketingConnectorPrompt(slug)"));
  assert.ok(page.includes("isMarketingText"));
  assert.ok(page.includes("documents: (isCrmConnector(slug)"));
  assert.ok(page.includes("isCustomerSupportConnector(slug)"));
});

test("marketing reads are safe and task status follows verified provider results", async () => {
  const read = await source("src/app/api/nexa/read-app/route.ts");
  const exec = await source("src/app/api/nexa/execute-step/route.ts");
  assert.ok(read.includes("if (isMarketingConnector(match.toolkit))"));
  assert.ok(read.includes("Marketing sends, campaigns, budget changes and sitemap submissions"));
  assert.ok(exec.includes("isMarketingConnector(toolkit)"));
});


test("marketing campaign sends require provider IDs, never display names as targets", async () => {
  const ts = await import("typescript");
  const marketingSource = await source("src/lib/nexa/marketingConnectors.ts");
  const compiled = ts.transpileModule(marketingSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const marketing = await import(moduleUrl);
  const schema = { parameters: { type: "object", properties: {}, required: [] } };
  const nameOnly = marketing.buildMarketingToolArgs(
    "send campaign newsletter campaign name: Spring Sale audience: Customers opt-in: confirmed suppression: checked",
    schema,
    "mailchimp",
  );
  assert.ok(nameOnly.missingRequired.some((item) => item.includes("provider campaign ID")));
  assert.ok(nameOnly.missingRequired.some((item) => item.includes("provider audience/segment/list ID")));
  assert.ok(nameOnly.missingRequired.some((item) => item.includes("connected provider account ID")));

  const exactIds = marketing.buildMarketingToolArgs(
    "send campaign newsletter campaign id: camp_123 audience id: aud_456 account id: acct_789",
    schema,
    "mailchimp",
  );
  assert.ok(exactIds.missingRequired.some((item) => item.includes("provider-verified opt-in")));
  assert.ok(exactIds.missingRequired.some((item) => item.includes("provider-verified suppression")));
  assert.ok(!exactIds.missingRequired.some((item) => item.includes("provider campaign ID")));
  assert.ok(!exactIds.missingRequired.some((item) => item.includes("provider audience/segment/list ID")));
  assert.ok(!exactIds.missingRequired.some((item) => item.includes("connected provider account ID")));
});

test("marketing intent classifies draft requests as non-executable", async () => {
  const ts = await import("typescript");
  const marketingSource = await source("src/lib/nexa/marketingConnectors.ts");
  const compiled = ts.transpileModule(marketingSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const marketing = await import(moduleUrl);
  assert.equal(marketing.getMarketingAction("draft a campaign for spring sale"), "unknown");
  assert.equal(marketing.getMarketingAction("write email copy for a newsletter"), "unknown");
  assert.equal(marketing.getMarketingAction("send newsletter campaign"), "send_campaign");
});


test("marketing budgets and bids reject zero amounts and mismatched currencies", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/marketingConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    budget: { type: "number" }, bid: { type: "number" }, currency: { type: "string" },
    period: { type: "string" }, campaign_id: { type: "string" },
  }, required: [] } };
  const zeroBudget = loaded.buildMarketingToolArgs(
    "set campaign budget: 0 USD daily campaign id: camp_123",
    tool,
    "googleads",
  );
  assert.ok(zeroBudget.missingRequired.some((item) => item.includes("positive budget amount")));
  const zeroBid = loaded.buildMarketingToolArgs(
    "set campaign bid: 0 USD campaign id: camp_123",
    tool,
    "googleads",
  );
  assert.ok(zeroBid.missingRequired.some((item) => item.includes("positive bid amount")));
  const mismatch = loaded.buildMarketingToolArgs(
    "set campaign budget: 20 USD daily bid: 2 EUR campaign id: camp_123",
    tool,
    "googleads",
  );
  assert.ok(mismatch.missingRequired.some((item) => item.includes("same explicitly stated currency")));
});


test("ad budget changes require exact account, target and supported period", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/marketingConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    account_id: { type: "string" }, campaign_id: { type: "string" },
    budget: { type: "number" }, currency: { type: "string" }, period: { type: "string" },
  }, required: [] } };
  const unscoped = loaded.buildMarketingToolArgs(
    "change budget: 50 USD/week",
    tool,
    "googleads",
  );
  assert.ok(unscoped.missingRequired.some((item) => item.includes("advertising account ID")));
  assert.ok(unscoped.missingRequired.some((item) => item.includes("campaign, ad set or ad group ID")));
  assert.ok(unscoped.missingRequired.some((item) => item.includes("daily or lifetime")));
  const scoped = loaded.buildMarketingToolArgs(
    "change budget: 50 USD/day account id: acct_123 campaign id: camp_456",
    tool,
    "googleads",
  );
  assert.equal(scoped.args.account_id, "acct_123");
  assert.equal(scoped.args.campaign_id, "camp_456");
  assert.ok(!scoped.missingRequired.some((item) => item.includes("advertising account ID")));
  assert.ok(!scoped.missingRequired.some((item) => item.includes("campaign, ad set or ad group ID")));
  assert.ok(!scoped.missingRequired.some((item) => item.includes("daily or lifetime")));
});
