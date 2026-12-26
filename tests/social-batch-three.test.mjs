import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("social batch three defines the ten catalogue connectors", async () => {
  const social = await source("src/lib/nexa/socialConnectors.ts");
  const catalog = await source("src/lib/composio/launchIntegrations.ts");
  for (const slug of [
    "instagram", "facebook", "linkedin", "twitter", "tiktok",
    "youtube", "reddit", "pinterest", "threads", "buffer",
  ]) {
    assert.ok(social.includes('slug: "' + slug + '"'), slug + " social profile missing");
    assert.ok(catalog.includes('slug: "' + slug + '"'), slug + " catalogue connector missing");
  }
  assert.ok(social.includes('aliases: ["x"]'));
  assert.ok(social.includes("SOCIAL_BATCH_THREE_SLUGS"));
});

test("social provider rules enforce platform-specific identities, IDs, media and channel safety", async () => {
  const social = await source("src/lib/nexa/socialConnectors.ts");
  assert.ok(social.includes("Facebook Pages"));
  assert.ok(social.includes("organization-page posts"));
  assert.ok(social.includes("subreddit’s rules"));
  assert.ok(social.includes("exact board ID"));
  assert.ok(social.includes("Never cross-post by default"));
  assert.ok(social.includes("Local attachments in this chat are temporary references"));
});

test("social chat distinguishes drafts from external posts and supports moderation", async () => {
  const social = await source("src/lib/nexa/socialConnectors.ts");
  assert.ok(social.includes("if (draftIntent && !explicitExternal)"));
  assert.ok(social.includes('return "post"'));
  assert.ok(social.includes('return "moderate"'));
  assert.ok(social.includes('return "message"'));
  assert.ok(social.includes("the exact recipient/user ID"));
  assert.ok(social.includes("the exact target post/comment ID"));
});

test("social action arguments use live schema keys and exact IDs, URLs and schedule", async () => {
  const social = await source("src/lib/nexa/socialConnectors.ts");
  assert.ok(social.includes("Object.keys(schema.properties)"));
  assert.ok(social.includes("schema.required.filter"));
  assert.ok(social.includes("explicitUrlFor"));
  assert.ok(social.includes("an exact scheduled date/time with timezone"));
  assert.ok(social.includes("a public media URL accepted by this provider"));
  assert.ok(social.includes("the exact post/comment/message ID to change"));
});

test("social writes are planned through live tools with approval and preview", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  assert.ok(planner.includes('if (write && isSocialConnector(app.slug) && app.slug !== "instagram")'));
  assert.ok(planner.includes("scoreSocialTool(app.slug, text, b)"));
  assert.ok(planner.includes("buildSocialToolArgs(text, tool)"));
  assert.ok(planner.includes("requiresApproval: true"));
  assert.ok(planner.includes("Social action preview:"));
  assert.ok(planner.includes("Nothing will be published, sent or changed until you approve"));
});

test("social connector chats have server rules and bounded temporary text references", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  const page = await source("src/app/chat/[slug]/page.tsx");
  assert.ok(route.includes("socialConnectorPrompt(connector.slug)"));
  assert.ok(route.includes("isSocialConnector(connector.slug)"));
  assert.ok(route.includes("Reference text files are supported in CRM, AI"));
  assert.ok(page.includes("socialConnectorPrompt(slug)"));
  assert.ok(page.includes("isSocialText"));
  assert.ok(page.includes('isSocialConnector(slug) && slug !== "instagram"'));
  assert.ok(page.includes("documents: (isCrmConnector(slug)"));
  assert.ok(page.includes("isCustomerSupportConnector(slug)"));
});

test("social reads are safe and provider task status follows verified execution", async () => {
  const read = await source("src/app/api/nexa/read-app/route.ts");
  const exec = await source("src/app/api/nexa/execute-step/route.ts");
  assert.ok(read.includes('if (isSocialConnector(match.toolkit) && match.toolkit !== "instagram")'));
  assert.ok(read.includes("Social posts, comments, replies, messages and moderation"));
  assert.ok(exec.includes('isSocialConnector(toolkit) && toolkit !== "instagram"'));
});


test("social draft updates stay in chat unless an external action is explicit", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/socialConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  assert.equal(loaded.getSocialAction("draft an update to my Instagram profile"), "unknown");
  assert.equal(loaded.getSocialAction("write a new post for Instagram"), "unknown");
  assert.equal(loaded.getSocialAction("update my Instagram profile bio"), "update");
  assert.equal(loaded.getSocialAction("publish this Instagram post"), "post");
});
