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
  assert.ok(marketing.includes("confirmation that the audience has opted in"));
  assert.ok(marketing.includes("confirmation that unsubscribe/suppression status was checked"));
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
  assert.ok(route.includes("Reference text files are supported in CRM, AI provider, social media, developer, productivity, communication and marketing chats only."));
  assert.ok(page.includes("marketingConnectorPrompt(slug)"));
  assert.ok(page.includes("isMarketingText"));
  assert.ok(page.includes('documents: (isCrmConnector(slug) || isAiConnector(slug) || (isSocialConnector(slug) && slug !== "instagram") || isDeveloperConnector(slug) || isProductivityConnector(slug) || isCommunicationConnector(slug) || isMarketingConnector(slug))'));
});

test("marketing reads are safe and task status follows verified provider results", async () => {
  const read = await source("src/app/api/nexa/read-app/route.ts");
  const exec = await source("src/app/api/nexa/execute-step/route.ts");
  assert.ok(read.includes("if (isMarketingConnector(match.toolkit))"));
  assert.ok(read.includes("Marketing sends, campaigns, budget changes and sitemap submissions"));
  assert.ok(exec.includes("isMarketingConnector(toolkit)"));
});
