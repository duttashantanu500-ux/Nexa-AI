import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("communication batch six defines the ten catalogue connectors", async () => {
  const communication = await source("src/lib/nexa/communicationConnectors.ts");
  const catalog = await source("src/lib/composio/launchIntegrations.ts");
  for (const slug of [
    "discord", "telegram", "whatsapp", "twilio", "zoom",
    "googlemeet", "microsoftteams", "sendgrid", "mailgun", "resend",
  ]) {
    assert.ok(communication.includes('slug: "' + slug + '"'), slug + " communication profile missing");
    assert.ok(catalog.includes('slug: "' + slug + '"'), slug + " catalogue connector missing");
  }
  assert.ok(communication.includes('aliases: ["whatsappbusiness"]'));
  assert.ok(communication.includes("COMMUNICATION_BATCH_SIX_SLUGS"));
});

test("communication rules enforce consent, exact identities and provider limits", async () => {
  const communication = await source("src/lib/nexa/communicationConnectors.ts");
  assert.ok(communication.includes("exact E.164 recipient"));
  assert.ok(communication.includes("explicit confirmation that the recipient opted in"));
  assert.ok(communication.includes("approved template"));
  assert.ok(communication.includes("Never mass-DM"));
  assert.ok(communication.includes("participant consent"));
  assert.ok(communication.includes("verified sender"));
});

test("communication intent distinguishes drafts, emails, messages, calls and meetings", async () => {
  const communication = await source("src/lib/nexa/communicationConnectors.ts");
  assert.ok(communication.includes("if (!explicit &&"));
  assert.ok(communication.includes('return "send"'));
  assert.ok(communication.includes('return "message"'));
  assert.ok(communication.includes('return "call"'));
  assert.ok(communication.includes('return "schedule"'));
  assert.ok(communication.includes('return "invite"'));
});

test("communication action arguments require exact recipients, consent, template IDs and timezones", async () => {
  const communication = await source("src/lib/nexa/communicationConnectors.ts");
  assert.ok(communication.includes("Object.keys(schema.properties)"));
  assert.ok(communication.includes("schema.required.filter"));
  assert.ok(communication.includes("the exact recipient phone number in E.164 format"));
  assert.ok(communication.includes("provider-verified recipient consent status read from the connected provider"));
  assert.ok(communication.includes("an approved WhatsApp template ID or existing conversation ID"));
  assert.ok(communication.includes("exact start and end date-times"));
  assert.ok(communication.includes("the exact phone number in E.164 format"));
});

test("communication writes require approval and show a review preview", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  assert.ok(planner.includes("if (write && isCommunicationConnector(app.slug))"));
  assert.ok(planner.includes("scoreCommunicationTool(app.slug, text, b)"));
  assert.ok(planner.includes("buildCommunicationToolArgs(text, tool, app.slug)"));
  assert.ok(planner.includes("requiresApproval: true"));
  assert.ok(planner.includes("Communication action preview:"));
  assert.ok(planner.includes("Confirm that this recipient opted in"));
});

test("communication chats enforce server rules and temporary references", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  const page = await source("src/app/chat/[slug]/page.tsx");
  assert.ok(route.includes("communicationConnectorPrompt(connector.slug)"));
  assert.ok(route.includes("isCommunicationConnector(connector.slug)"));
  assert.ok(route.includes("Reference text files are supported in CRM, AI"));
  assert.ok(page.includes("communicationConnectorPrompt(slug)"));
  assert.ok(page.includes("isCommunicationText"));
  assert.ok(page.includes("documents: (isCrmConnector(slug)"));
  assert.ok(page.includes("isCustomerSupportConnector(slug)"));
});

test("communication reads stay read-only and task status follows verified provider results", async () => {
  const read = await source("src/app/api/nexa/read-app/route.ts");
  const exec = await source("src/app/api/nexa/execute-step/route.ts");
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.ok(read.includes("if (isCommunicationConnector(match.toolkit))"));
  assert.ok(exec.includes("const stepSaved = await updateStepResult"));
  assert.ok(exec.includes("await syncLinkedTeamTask"));
  assert.ok(store.includes('steps.every((step) => step.status === "completed" && step.verified === true)'));
});

test("communication draft-reply requests are not treated as sends", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/communicationConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  assert.equal(loaded.getCommunicationAction("draft a reply to this email"), "unknown");
  assert.equal(loaded.getCommunicationAction("write an email reply"), "unknown");
  assert.notEqual(loaded.getCommunicationAction("send a reply to this email"), "unknown");
});


test("communication sends never treat prompt text as proof of recipient consent", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/communicationConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    to: { type: "string" }, body: { type: "string" }, phone_number: { type: "string" },
    template_id: { type: "string" },
  }, required: [] } };
  const message = loaded.buildCommunicationToolArgs(
    "send WhatsApp message to +14155550123 body: hello recipient consent: confirmed template id: tpl_123",
    tool,
    "whatsapp",
  );
  assert.ok(message.missingRequired.some((item) => item.includes("provider-verified recipient consent")));
  const call = loaded.buildCommunicationToolArgs(
    "call +14155550123 recipient consent: yes",
    tool,
    "twilio",
  );
  assert.ok(call.missingRequired.some((item) => item.includes("provider-verified recipient consent")));
});


test("communication requires provider sender identity and exact server/channel/chat IDs", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/communicationConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const emailTool = { parameters: { type: "object", properties: {
    to: { type: "string" }, from: { type: "string" }, subject: { type: "string" }, body: { type: "string" },
  }, required: [] } };
  const email = loaded.buildCommunicationToolArgs(
    "send email to customer@example.com from spoof@example.com subject: Hello body: Hi",
    emailTool,
    "sendgrid",
  );
  assert.equal(email.args.from, undefined);
  assert.ok(email.missingRequired.some((item) => item.includes("provider-verified sender identity")));
  const chatTool = { parameters: { type: "object", properties: {
    guild_id: { type: "string" }, channel_id: { type: "string" }, message: { type: "string" },
  }, required: [] } };
  const discordNameOnly = loaded.buildCommunicationToolArgs(
    "send Discord message channel: general body: hello",
    chatTool,
    "discord",
  );
  assert.ok(discordNameOnly.missingRequired.some((item) => item.includes("exact Discord server/guild ID")));
  assert.ok(discordNameOnly.missingRequired.some((item) => item.includes("exact Discord channel ID")));
  const discordIds = loaded.buildCommunicationToolArgs(
    "send Discord message server id: guild_123 channel id: chan_456 body: hello",
    chatTool,
    "discord",
  );
  assert.equal(discordIds.args.guild_id, "guild_123");
  assert.equal(discordIds.args.channel_id, "chan_456");
  assert.equal(discordIds.missingRequired.length, 0);
});


test("Telegram, Teams and meeting-provider routes require exact provider identifiers", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/communicationConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const chatTool = { parameters: { type: "object", properties: {
    chat_id: { type: "string" }, group_id: { type: "string" },
    team_id: { type: "string" }, channel_id: { type: "string" }, message: { type: "string" },
  }, required: [] } };
  const telegramName = loaded.buildCommunicationToolArgs(
    "send Telegram message channel: announcements body: hello",
    chatTool,
    "telegram",
  );
  assert.ok(telegramName.missingRequired.some((item) => item.includes("exact Telegram bot chat")));
  const telegramId = loaded.buildCommunicationToolArgs(
    "send Telegram message chat id: chat_123 body: hello",
    chatTool,
    "telegram",
  );
  assert.equal(telegramId.args.chat_id, "chat_123");
  const teams = loaded.buildCommunicationToolArgs(
    "send Teams message team id: team_123 channel id: channel_456 body: hello",
    chatTool,
    "microsoftteams",
  );
  assert.equal(teams.args.team_id, "team_123");
  assert.equal(teams.args.channel_id, "channel_456");
  const meet = loaded.buildCommunicationToolArgs(
    "schedule Google Meet title: Demo start: 2026-12-28T10:00:00Z end: 2026-12-28T10:30:00Z with: guest@example.com",
    chatTool,
    "googlemeet",
  );
  assert.ok(meet.missingRequired.some((item) => item.includes("exact Google Calendar ID")));
});
