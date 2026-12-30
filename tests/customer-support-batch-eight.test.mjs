import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("customer support batch eight defines the ten catalogue providers", async () => {
  const support = await source("src/lib/nexa/customerSupportConnectors.ts");
  const catalog = await source("src/lib/composio/launchIntegrations.ts");
  for (const slug of [
    "zendesk", "freshdesk", "intercom", "helpscout", "crisp",
    "gorgias", "tawkto", "jiraservicemanagement", "front", "zohodesk",
  ]) {
    assert.ok(support.includes('slug: "' + slug + '"'), slug + " support profile missing");
    assert.ok(catalog.includes('slug: "' + slug + '"'), slug + " catalogue connector missing");
  }
  assert.ok(support.includes("CUSTOMER_SUPPORT_BATCH_EIGHT_SLUGS"));
});

test("support rules separate public replies from private notes and protect customer data", async () => {
  const support = await source("src/lib/nexa/customerSupportConnectors.ts");
  assert.ok(support.includes("private note into a public reply or vice versa"));
  assert.ok(support.includes("private note into a public reply or vice versa"));
  assert.ok(support.includes("Never expose internal notes"));
  assert.ok(support.includes("bulk-message customers"));
  assert.ok(support.includes("explicit approval in Activity"));
});

test("support intent distinguishes read, reply, create, assign, close and reopen", async () => {
  const support = await source("src/lib/nexa/customerSupportConnectors.ts");
  for (const action of ["read", "reply", "create", "assign", "close", "reopen", "tag", "update"]) {
    assert.ok(support.includes('"' + action + '"'), action + " action missing");
  }
  assert.ok(support.includes("getCustomerSupportAction"));
});

test("support arguments use live schema and require exact ticket identifiers", async () => {
  const support = await source("src/lib/nexa/customerSupportConnectors.ts");
  assert.ok(support.includes("Object.keys(schema.properties)"));
  assert.ok(support.includes("schema.required.filter"));
  assert.ok(support.includes("the exact ticket, case, conversation or issue ID"));
  assert.ok(support.includes("the exact reply or private note text"));
  assert.ok(support.includes("whether this is a public customer reply or a private internal note"));
  assert.ok(support.includes("const explicitBody"));
  assert.ok(support.includes("the new ticket subject"));
  assert.ok(support.includes("the exact field and new value to update"));
  assert.ok(support.includes("bulk support operations are not supported"));
  assert.ok(support.includes("delete and merge operations are not enabled"));
});

test("support connector chats receive provider rules and temporary bounded references", async () => {
  const chat = await source("src/app/api/nexa/chat/route.ts");
  const page = await source("src/app/chat/[slug]/page.tsx");
  assert.ok(chat.includes("customerSupportConnectorPrompt(connector.slug)"));
  assert.ok(chat.includes("isCustomerSupportConnector(connector.slug)"));
  assert.ok(page.includes("customerSupportConnectorPrompt(slug)"));
  assert.ok(page.includes("isCustomerSupportConnector(slug)"));
  assert.ok(page.includes("const isCustomerSupportText"));
  assert.ok(page.includes("isCustomerSupportText"));
  assert.ok(page.includes("isCustomerSupportConnector(slug) ? getCustomerSupportAction(message)"));
  assert.ok(page.includes("documents: (isCrmConnector(slug)"));
  assert.ok(page.includes("isCustomerSupportConnector(slug)"));
});

test("support writes require approval and read requests use only safe live tools", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  const read = await source("src/app/api/nexa/read-app/route.ts");
  const exec = await source("src/app/api/nexa/execute-step/route.ts");
  assert.ok(planner.includes("if (write && isCustomerSupportConnector(app.slug))"));
  assert.ok(planner.includes("scoreCustomerSupportTool(app.slug, text, b)"));
  assert.ok(planner.includes("buildCustomerSupportToolArgs(text, tool)"));
  assert.ok(planner.includes("requiresApproval: true"));
  assert.ok(planner.includes("Customer support action preview:"));
  assert.ok(read.includes("if (isCustomerSupportConnector(match.toolkit))"));
  assert.ok(read.includes("getCustomerSupportAction(message) !== \"read\""));
  assert.ok(read.includes("scoreCustomerSupportTool(match.toolkit, message, b)"));
  assert.ok(exec.includes("const stepSaved = await updateStepResult"));
  assert.ok(exec.includes("await syncLinkedTeamTask"));
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.ok(store.includes('steps.every((step) => step.status === "completed" && step.verified === true)'));
});

test("support draft-only requests stay out of provider write actions", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/customerSupportConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  assert.equal(loaded.getCustomerSupportAction("draft a reply to the customer"), "unknown");
  assert.equal(loaded.getCustomerSupportAction("write a reply"), "unknown");
  assert.notEqual(loaded.getCustomerSupportAction("send a reply to the customer"), "unknown");
  assert.equal(loaded.getCustomerSupportAction("review ticket id: 123 and send a reply"), "unknown");
  assert.equal(loaded.getCustomerSupportAction("assign ticket id: 123 and close it"), "unknown");
  assert.equal(loaded.getCustomerSupportAction("create a ticket and assign it to agent id: 456"), "unknown");
});


test("support reply tool scoring fails closed when public/private visibility does not match", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/customerSupportConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const privateRequest = "add private internal note ticket id: 123 body: follow up tomorrow";
  const publicRequest = "send public customer-visible reply ticket id: 123 body: we are investigating";
  const privateTool = { slug: "create_internal_note", name: "Create internal note", description: "private internal note" };
  const publicTool = { slug: "send_public_reply", name: "Send public reply", description: "public customer-visible reply" };
  const ambiguousTool = { slug: "add_comment", name: "Add comment", description: "add a comment to a ticket" };
  assert.ok(loaded.scoreCustomerSupportTool("zendesk", privateRequest, privateTool) > 0);
  assert.equal(loaded.scoreCustomerSupportTool("zendesk", privateRequest, publicTool), -100);
  assert.equal(loaded.scoreCustomerSupportTool("zendesk", privateRequest, ambiguousTool), -100);
  assert.ok(loaded.scoreCustomerSupportTool("zendesk", publicRequest, publicTool) > 0);
  assert.equal(loaded.scoreCustomerSupportTool("zendesk", publicRequest, privateTool), -100);
  assert.equal(loaded.scoreCustomerSupportTool("zendesk", publicRequest, ambiguousTool), -100);
});


test("support assignment requires an exact provider agent ID, not a free-text name", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/customerSupportConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    ticket_id: { type: "string" }, assignee_id: { type: "string" },
  }, required: ["ticket_id", "assignee_id"] } };
  const nameOnly = loaded.buildCustomerSupportToolArgs(
    "assign ticket id: ticket_123 to John Smith",
    tool,
  );
  assert.equal(nameOnly.args.assignee_id, undefined);
  assert.ok(nameOnly.missingRequired.some((item) => item.includes("provider-resolved agent or assignee ID")));
  const exactId = loaded.buildCustomerSupportToolArgs(
    "assign ticket id: ticket_123 assignee id: agent_456",
    tool,
  );
  assert.equal(exactId.args.assignee_id, "agent_456");
  assert.equal(exactId.missingRequired.length, 0);
});


test("support ticket, case, conversation and chat IDs map only to matching fields", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/customerSupportConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    ticket_id: { type: "string" }, case_id: { type: "string" },
    conversation_id: { type: "string" }, chat_id: { type: "string" },
    issue_id: { type: "string" }, resource_id: { type: "string" },
  }, required: [] } };
  const ticket = loaded.buildCustomerSupportToolArgs("close ticket id: ticket_123", tool);
  assert.equal(ticket.args.ticket_id, "ticket_123");
  assert.equal(ticket.args.case_id, undefined);
  assert.equal(ticket.args.conversation_id, undefined);
  const conversation = loaded.buildCustomerSupportToolArgs("close conversation id: conv_123", tool);
  assert.equal(conversation.args.conversation_id, "conv_123");
  assert.equal(conversation.args.ticket_id, undefined);
  const ambiguous = loaded.buildCustomerSupportToolArgs(
    "close ticket id: ticket_123 conversation id: conv_456",
    tool,
  );
  assert.equal(ambiguous.args.resource_id, undefined);
  assert.equal(ambiguous.args.ticket_id, "ticket_123");
  assert.equal(ambiguous.args.conversation_id, "conv_456");
  assert.equal(ambiguous.missingRequired.length, 0);
  const genericOnly = loaded.buildCustomerSupportToolArgs(
    "close ticket id: ticket_123 conversation id: conv_456",
    { parameters: { type: "object", properties: { resource_id: { type: "string" } }, required: ["resource_id"] } },
  );
  assert.equal(genericOnly.args.resource_id, undefined);
  assert.ok(genericOnly.missingRequired.some((item) => item.includes("exact ticket, case, conversation or issue ID")));
});


test("support assignee names are not mistaken for provider IDs", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/customerSupportConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    ticket_id: { type: "string" }, assignee_id: { type: "string" }, priority: { type: "string" },
  }, required: [] } };
  const nameOnly = loaded.buildCustomerSupportToolArgs(
    "assign ticket id: ticket_123 assignee: Alex priority: high",
    tool,
  );
  assert.equal(nameOnly.args.assignee_id, undefined);
  assert.ok(nameOnly.missingRequired.some((item) => item.includes("provider-resolved agent or assignee ID")));
  const exact = loaded.buildCustomerSupportToolArgs(
    "assign ticket id: ticket_123 assignee id: usr_123 priority: high",
    tool,
  );
  assert.equal(exact.args.assignee_id, "usr_123");
  assert.ok(!exact.missingRequired.some((item) => item.includes("provider-resolved agent or assignee ID")));
});

test("support replies fail closed when the tool schema cannot encode visibility", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/customerSupportConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const noVisibility = loaded.buildCustomerSupportToolArgs(
    "send public reply ticket id: ticket_123 reply: Thanks for reaching out",
    { parameters: { type: "object", properties: { ticket_id: { type: "string" }, body: { type: "string" } }, required: [] } },
  );
  assert.ok(noVisibility.missingRequired.some((item) => item.includes("cannot safely express this visibility")));
  const wrongVisibilityType = loaded.buildCustomerSupportToolArgs(
    "send public reply ticket id: ticket_123 reply: Thanks for reaching out",
    { parameters: { type: "object", properties: {
      ticket_id: { type: "string" }, body: { type: "string" }, is_public: { type: "string" },
    }, required: [] } },
  );
  assert.equal(wrongVisibilityType.args.is_public, undefined);
  assert.ok(wrongVisibilityType.missingRequired.some((item) => item.includes("cannot safely express this visibility")));
  const privateNote = loaded.buildCustomerSupportToolArgs(
    "send private internal note ticket id: ticket_123 note: Check refund status",
    { parameters: { type: "object", properties: { ticket_id: { type: "string" }, body: { type: "string" }, is_public: { type: "boolean" } }, required: [] } },
  );
  assert.equal(privateNote.args.is_public, false);
  assert.ok(!privateNote.missingRequired.some((item) => item.includes("cannot safely express this visibility")));
});


test("support ticket and conversation display names are not accepted as provider IDs", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/customerSupportConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    ticket_id: { type: "string" }, conversation_id: { type: "string" }, body: { type: "string" },
  }, required: [] } };
  const displayName = loaded.buildCustomerSupportToolArgs(
    "send public reply ticket: Refund issue conversation: Customer chat reply: We are checking this",
    tool,
  );
  assert.equal(displayName.args.ticket_id, undefined);
  assert.equal(displayName.args.conversation_id, undefined);
  assert.ok(displayName.missingRequired.some((item) => item.includes("exact ticket, case, conversation or issue ID")));
  const exact = loaded.buildCustomerSupportToolArgs(
    "send public reply ticket id: ticket_123 conversation id: conv_456 reply: We are checking this",
    tool,
  );
  assert.equal(exact.args.ticket_id, "ticket_123");
  assert.equal(exact.args.conversation_id, "conv_456");
});
