import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("marketing batch seven defines the ten catalogue connectors", async () => {
  const marketing = await source("src/lib/nexa/marketingConnectors.ts");
  const catalog = await source("src/lib/composio/launchIntegrations.ts");
  for (const slug of [
    "mailchimp", "brevo", "klaviyo", "activecampaign", "hubspot",
    "googleads", "metaads", "linkedin_ads", "semrush", "ahrefs",
  ]) {
    assert.ok(marketing.includes('slug: "' + slug + '"'), slug + " marketing profile missing");
    assert.ok(catalog.includes('slug: "' + slug + '"'), slug + " catalogue connector missing");
  }
  assert.ok(marketing.includes('aliases: ["linkedinads"]'));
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
  assert.ok(planner.includes('if (write && isMarketingConnector(app.slug) && (app.slug !== "hubspot" || isHubSpotMarketingIntent(text)))'));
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
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.ok(read.includes("isMarketingConnector(match.toolkit) && (match.toolkit !== "hubspot" || isHubSpotMarketingIntent(message))"));
  assert.ok(exec.includes("const stepSaved = await updateStepResult"));
  assert.ok(exec.includes("await syncLinkedTeamTask"));
  assert.ok(store.includes('steps.every((step) => step.status === "completed" && step.verified === true)'));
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
  assert.equal(marketing.getMarketingAction("create campaign copy for a spring sale"), "unknown");
  assert.equal(marketing.getMarketingAction("create ad copy for a product launch"), "unknown");
  assert.equal(marketing.getMarketingAction("create an ad campaign with budget: 50 USD daily"), "create");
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


test("marketing intent and tool scoring distinguish drafts from live campaign actions", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/marketingConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  assert.equal(loaded.getMarketingAction("draft an ad"), "unknown");
  assert.equal(loaded.getMarketingAction("write campaign copy"), "unknown");
  assert.equal(loaded.getMarketingAction("prepare a newsletter"), "unknown");
  assert.equal(loaded.getMarketingAction("create an ad campaign"), "create");
  assert.equal(loaded.getMarketingAction("create ad campaign with budget: 50 USD daily"), "create");
  assert.equal(loaded.getMarketingAction("launch campaign"), "send_campaign");
  assert.equal(loaded.getMarketingAction("set daily budget"), "budget");
  assert.equal(loaded.getMarketingAction("pause campaign"), "pause");
  const readTool = { slug: "list_campaigns", name: "List campaigns", description: "search and list campaigns" };
  const sendTool = { slug: "send_campaign", name: "Send campaign", description: "launch campaign newsletter" };
  assert.ok(loaded.scoreMarketingTool("mailchimp", "show campaigns", readTool) > 0);
  assert.ok(loaded.scoreMarketingTool("mailchimp", "launch campaign", sendTool) > 0);
  assert.equal(loaded.scoreMarketingTool("mailchimp", "draft a newsletter", sendTool), -100);
});

test("marketing ad creation requires account, budget and explicit targeting support", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/marketingConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    name: { type: "string" }, budget: { type: "number" }, currency: { type: "string" },
    period: { type: "string" }, account_id: { type: "string" }, targeting_spec: { type: "string" },
  }, required: [] } };
  const unscoped = loaded.buildMarketingToolArgs(
    "create ad campaign name: Brand Launch budget: 50 USD daily targeting: women in US",
    tool,
    "googleads",
  );
  assert.ok(unscoped.missingRequired.some((item) => item.includes("ad account/customer account ID")));
  const scoped = loaded.buildMarketingToolArgs(
    "create ad campaign name: Brand Launch account id: act_123 budget: 50 USD daily targeting: women in US",
    tool,
    "googleads",
  );
  assert.ok(!scoped.missingRequired.some((item) => item.includes("ad account/customer account ID")));
  const unsupportedCurrency = loaded.buildMarketingToolArgs(
    "set campaign budget: 50 BTC daily campaign id: camp_123",
    tool,
    "googleads",
  );
  assert.ok(unsupportedCurrency.missingRequired.some((item) => item.includes("exact numeric budget or bid amount")));
});


test("new marketing providers have safe provider-specific behaviour", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/marketingConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  assert.deepEqual(loaded.MARKETING_BATCH_SEVEN_SLUGS, [
    "mailchimp", "brevo", "klaviyo", "activecampaign", "hubspot",
    "googleads", "metaads", "linkedin_ads", "semrush", "ahrefs",
  ]);
  for (const slug of ["hubspot", "linkedin_ads", "semrush", "ahrefs"]) {
    assert.equal(loaded.isMarketingConnector(slug), true, slug);
  }
  assert.equal(loaded.isHubSpotMarketingIntent("send marketing email campaign"), true);
  assert.equal(loaded.isHubSpotMarketingIntent("update deal id: deal_123"), false);
  const planner = await source("src/lib/nexa/executionPlan.ts");
  const readRoute = await source("src/app/api/nexa/read-app/route.ts");
  assert.match(planner, /app\.slug !== "hubspot" \|\| isHubSpotMarketingIntent\(text\)/);
  assert.match(readRoute, /match\.toolkit !== "hubspot" \|\| isHubSpotMarketingIntent\(message\)/);
  assert.equal(loaded.getMarketingAction("show backlink profile for example.com"), "read");
  assert.equal(loaded.scoreMarketingTool("semrush", "show backlink profile", {
    slug: "SEMRUSH_BACKLINKS_OVERVIEW", name: "Backlinks overview",
  }) > 0, true);
  assert.equal(loaded.scoreMarketingTool("ahrefs", "show keyword metrics", {
    slug: "AHREFS_EXPLORE_KEYWORDS_OVERVIEW", name: "Explore keywords overview",
  }) > 0, true);
  assert.equal(loaded.scoreMarketingTool("semrush", "create project", {
    slug: "SEMRUSH_V4_CREATE_PROJECT", name: "Create project",
  }), -100);
  assert.equal(loaded.scoreMarketingTool("ahrefs", "delete project", {
    slug: "AHREFS_DELETE_PROJECT", name: "Delete project",
  }), -100);
  assert.ok(loaded.scoreMarketingTool("linkedin_ads", "show campaign analytics", {
    slug: "LINKEDIN_ADS_GET_AD_ANALYTICS", name: "Get ad analytics",
  }) > 0);
  const leadForm = loaded.buildMarketingToolArgs(
    "create lead form name: Product Demo",
    { parameters: { type: "object", properties: { name: { type: "string" } }, required: [] } },
    "linkedin_ads",
  );
  assert.ok(!leadForm.missingRequired.some((item) => item.includes("initial budget")));
  assert.ok(!leadForm.missingRequired.some((item) => item.includes("targeting criteria")));
  const linkedinWrite = loaded.buildMarketingToolArgs(
    "create ad campaign name: Spring Launch account id: 123456 budget: 50 USD daily targeting: senior marketers in India",
    { parameters: { type: "object", properties: {
      name: { type: "string" }, account_id: { type: "string" }, budget: { type: "number" },
      currency: { type: "string" }, period: { type: "string" }, targeting: { type: "string" },
    }, required: [] } },
    "linkedin_ads",
  );
  assert.equal(linkedinWrite.args.account_id, "123456");
  assert.ok(!linkedinWrite.missingRequired.some((item) => item.includes("ad account/customer account ID")));
  assert.equal(linkedinWrite.args.targeting, "senior marketers in India");
  assert.ok(!linkedinWrite.missingRequired.some((item) => item.includes("provider tool schema")));
});
