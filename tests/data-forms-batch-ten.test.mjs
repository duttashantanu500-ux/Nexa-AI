import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("data and forms batch ten defines the ten catalogue connectors", async () => {
  const data = await source("src/lib/nexa/dataFormsConnectors.ts");
  const catalog = await source("src/lib/composio/launchIntegrations.ts");
  for (const slug of [
    "supabase", "firebase", "postgresql", "mysql", "dropbox",
    "box", "typeform", "googleforms", "calendly", "googletasks",
  ]) {
    assert.ok(data.includes('slug: "' + slug + '"'), slug + " data profile missing");
    assert.ok(catalog.includes('slug: "' + slug + '"'), slug + " catalogue connector missing");
  }
  assert.ok(data.includes("DATA_FORMS_BATCH_TEN_SLUGS"));
});

test("database safeguards keep production schema, auth and destructive SQL protected", async () => {
  const data = await source("src/lib/nexa/dataFormsConnectors.ts");
  assert.ok(data.includes("Supabase production schema and auth/security changes are not enabled here"));
  assert.ok(data.includes("Never run DROP, TRUNCATE, ALTER, GRANT, REVOKE"));
  assert.ok(data.includes("verifiably bounded key/ID predicate"));
  assert.ok(data.includes("destructive database-wide operations are blocked"));
  assert.ok(data.includes("schema, permission, policy and destructive SQL changes are blocked"));
});

test("data and forms intent separates safe reads from external writes", async () => {
  const data = await source("src/lib/nexa/dataFormsConnectors.ts");
  for (const action of ["read", "create", "update", "delete", "share", "upload", "schedule", "unknown"]) {
    assert.ok(data.includes('"' + action + '"'), action + " action missing");
  }
  assert.ok(data.includes("insert\\s+into"));
  assert.ok(data.includes("delete\\s+from"));
});

test("data and forms argument building is schema-limited and asks for exact values", async () => {
  const data = await source("src/lib/nexa/dataFormsConnectors.ts");
  assert.ok(data.includes("Object.keys(schema.properties)"));
  assert.ok(data.includes("schema.required.filter"));
  assert.ok(data.includes("the exact recipient email address"));
  assert.ok(data.includes("a provider-supported public file URL"));
  assert.ok(data.includes("the exact destination folder/path"));
  assert.ok(data.includes("the exact start and end date-times"));
  assert.ok(data.includes("the event timezone"));
  assert.ok(data.includes("the invitee email address"));
  assert.ok(data.includes("the exact SQL statement or provider query"));
});

test("data and forms chats use provider rules and temporary references", async () => {
  const chat = await source("src/app/api/nexa/chat/route.ts");
  const page = await source("src/app/chat/[slug]/page.tsx");
  assert.ok(chat.includes("dataFormsConnectorPrompt(connector.slug)"));
  assert.ok(chat.includes("isDataFormsConnector(connector.slug)"));
  assert.ok(page.includes("dataFormsConnectorPrompt(slug)"));
  assert.ok(page.includes("isDataFormsConnector(slug)"));
  assert.ok(page.includes("const isDataFormsText"));
  assert.ok(page.includes("documents: (isCrmConnector(slug)"));
  assert.ok(page.includes("isDataFormsConnector(slug) && turnAttachments.some"));
});

test("data and forms writes require approval and safe reads use live tools", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  const read = await source("src/app/api/nexa/read-app/route.ts");
  const exec = await source("src/app/api/nexa/execute-step/route.ts");
  assert.ok(planner.includes("if (write && isDataFormsConnector(app.slug))"));
  assert.ok(planner.includes("scoreDataFormsTool(app.slug, text, b)"));
  assert.ok(planner.includes("buildDataFormsToolArgs(text, tool, app.slug)"));
  assert.ok(planner.includes("requiresApproval: true"));
  assert.ok(planner.includes("Data & forms action preview:"));
  assert.ok(read.includes("isDataFormsConnector(match.toolkit)"));
  assert.ok(read.includes("getDataFormsAction(message, match.toolkit) !== \"read\""));
  assert.ok(read.includes("scoreDataFormsTool(match.toolkit, message, b)"));
  assert.ok(exec.includes("const stepSaved = await updateStepResult"));
  assert.ok(exec.includes("await syncLinkedTeamTask"));
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.ok(store.includes('steps.every((step) => step.status === "completed" && step.verified === true)'));
});

test("data and forms draft-only requests stay out of provider write actions", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/dataFormsConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  assert.equal(loaded.getDataFormsAction("draft a form", "googleforms"), "unknown");
  assert.equal(loaded.getDataFormsAction("write a task description", "googleforms"), "unknown");
  assert.notEqual(loaded.getDataFormsAction("publish a form", "googleforms"), "unknown");
});


test("database writes reject tautological and unbounded WHERE clauses", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/dataFormsConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } };
  const tautology = loaded.buildDataFormsToolArgs(
    "UPDATE users SET active = false WHERE 1=1",
    tool,
    "supabase",
  );
  assert.ok(tautology.missingRequired.some((item) => item.includes("verifiably bounded key/ID predicate")));
  const broad = loaded.buildDataFormsToolArgs(
    "DELETE FROM users WHERE id IS NOT NULL",
    tool,
    "postgresql",
  );
  assert.ok(broad.missingRequired.some((item) => item.includes("verifiably bounded key/ID predicate")));
  const bounded = loaded.buildDataFormsToolArgs(
    "UPDATE users SET active = false WHERE id = 'user_123'",
    tool,
    "supabase",
  );
  assert.ok(!bounded.missingRequired.some((item) => item.includes("verifiably bounded key/ID predicate")));
  assert.equal(
    loaded.getDataFormsAction("WITH changed AS (UPDATE users SET active = false WHERE id = 'user_123' RETURNING *) SELECT * FROM changed", "postgresql"),
    "update",
  );
  assert.equal(
    loaded.getDataFormsAction("WITH removed AS (DELETE FROM users WHERE id = 'user_123' RETURNING *) SELECT * FROM removed", "postgresql"),
    "delete",
  );
  assert.equal(
    loaded.getDataFormsAction("WITH users_read AS (SELECT * FROM users) SELECT * FROM users_read", "postgresql"),
    "read",
  );
  assert.equal(loaded.getDataFormsAction("SELECT * INTO OUTFILE '/tmp/export.csv' FROM users", "mysql"), "unknown");
  assert.equal(loaded.getDataFormsAction("SELECT * FROM users FOR UPDATE", "postgresql"), "unknown");
  assert.equal(
    loaded.getDataFormsAction("UPDATE users SET active = false WHERE id = 'user_123'; DELETE FROM users WHERE id = 'user_456'", "postgresql"),
    "unknown",
  );
});


test("data and forms resource IDs map only to matching schema fields", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/dataFormsConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    file_id: { type: "string" }, folder_id: { type: "string" },
    document_id: { type: "string" }, form_id: { type: "string" },
    task_id: { type: "string" }, resource_id: { type: "string" },
  }, required: [] } };
  const file = loaded.buildDataFormsToolArgs("update file id: file_123", tool, "dropbox");
  assert.equal(file.args.file_id, "file_123");
  assert.equal(file.args.folder_id, undefined);
  assert.equal(file.args.document_id, undefined);
  assert.equal(file.args.form_id, undefined);
  const form = loaded.buildDataFormsToolArgs("update form id: form_123", tool, "typeform");
  assert.equal(form.args.form_id, "form_123");
  assert.equal(form.args.file_id, undefined);
  assert.equal(form.args.document_id, undefined);
  const ambiguous = loaded.buildDataFormsToolArgs("update file id: file_123 folder id: folder_456", tool, "dropbox");
  assert.equal(ambiguous.args.resource_id, undefined);
  const upload = loaded.buildDataFormsToolArgs("upload file https://example.com/a.pdf destination: Reports", tool, "dropbox");
  assert.ok(upload.missingRequired.some((item) => item.includes("provider-resolved destination folder ID")));
});


test("SQL writes require live project/database/schema scope and a row-count preview", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/dataFormsConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    query: { type: "string" }, project_id: { type: "string" },
    database_id: { type: "string" }, schema_id: { type: "string" },
  }, required: [] } };
  const sql = loaded.buildDataFormsToolArgs(
    "UPDATE users SET active = false WHERE id = 'user_123' project id: proj_123 database id: db_123 schema id: public",
    tool,
    "supabase",
  );
  assert.ok(sql.missingRequired.some((item) => item.includes("provider-confirmed connected project/database/schema")));
  assert.ok(sql.missingRequired.some((item) => item.includes("read-only SQL preview")));
  const unscoped = loaded.buildDataFormsToolArgs("DELETE FROM users WHERE id = 'user_123'", tool, "postgresql");
  assert.ok(unscoped.missingRequired.some((item) => item.includes("exact connected database project ID")));
  assert.ok(unscoped.missingRequired.some((item) => item.includes("exact connected database ID")));
  const multiStatement = loaded.buildDataFormsToolArgs(
    "UPDATE users SET active = false WHERE id = 'user_123'; SELECT * FROM users",
    tool,
    "postgresql",
  );
  assert.ok(multiStatement.missingRequired.some((item) => item.includes("exactly one SQL statement")));
});

test("Calendly bookings require a provider-resolved event type and verified slot availability", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/dataFormsConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    event_type_id: { type: "string" }, start_time: { type: "string" },
    end_time: { type: "string" }, email: { type: "string" },
  }, required: [] } };
  const booking = loaded.buildDataFormsToolArgs(
    "book Calendly appointment event type id: evt_123 start: 2026-12-28T10:00:00Z end: 2026-12-28T10:30:00Z invitee: guest@example.com",
    tool,
    "calendly",
  );
  assert.equal(booking.args.event_type_id, "evt_123");
  assert.ok(booking.missingRequired.some((item) => item.includes("provider-confirmed availability")));
});


test("SQL scope identifiers never leak into generic resource ID fields", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/dataFormsConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    id: { type: "string" }, query: { type: "string" }, project_id: { type: "string" },
    database_id: { type: "string" }, schema_id: { type: "string" },
  }, required: [] } };
  const result = loaded.buildDataFormsToolArgs(
    "UPDATE users SET active = false WHERE id = 'user_123' project id: proj_123 database id: db_123 schema id: public",
    tool,
    "supabase",
  );
  assert.equal(result.args.id, undefined);
  assert.equal(result.args.project_id, "proj_123");
  assert.equal(result.args.database_id, "db_123");
  assert.equal(result.args.schema_id, "public");
  assert.ok(!result.missingRequired.some((item) => item.includes("exact file, folder, form")));
});


test("data resource IDs cannot cross-map and moves require distinct source and destination IDs", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/dataFormsConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const fileTool = { parameters: { type: "object", properties: {
    file_id: { type: "string" }, folder_id: { type: "string" }, resource_id: { type: "string" },
  }, required: [] } };
  const crossMapped = loaded.buildDataFormsToolArgs(
    "update folder id: folder_123",
    fileTool,
    "dropbox",
  );
  assert.equal(crossMapped.args.file_id, undefined);
  assert.equal(crossMapped.args.folder_id, "folder_123");
  assert.equal(crossMapped.args.resource_id, "folder_123");
  const ambiguous = loaded.buildDataFormsToolArgs(
    "update file id: file_123 folder id: folder_456",
    { parameters: { type: "object", properties: { resource_id: { type: "string" } }, required: [] } },
    "dropbox",
  );
  assert.equal(ambiguous.args.resource_id, undefined);
  const missingDestination = loaded.buildDataFormsToolArgs(
    "move file id: file_123 destination: Archive",
    fileTool,
    "dropbox",
  );
  assert.ok(missingDestination.missingRequired.some((item) => item.includes("destination folder ID")));
  const validMove = loaded.buildDataFormsToolArgs(
    "move file id: file_123 folder id: folder_456 destination: Archive",
    fileTool,
    "dropbox",
  );
  assert.ok(!validMove.missingRequired.some((item) => item.includes("destination folder ID")));
});

test("SQL mutation predicates require a concrete key value, not only a column name", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/dataFormsConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: { query: { type: "string" } }, required: [] } };
  const incomplete = loaded.buildDataFormsToolArgs(
    "UPDATE users SET active = false WHERE id; project id: proj_123 database id: db_123 schema id: public",
    tool,
    "postgresql",
  );
  assert.ok(incomplete.missingRequired.some((item) => item.includes("verifiably bounded key/ID predicate")));
  const safeShape = loaded.buildDataFormsToolArgs(
    "UPDATE users SET active = false WHERE id = 'user_123' project id: proj_123 database id: db_123 schema id: public",
    tool,
    "postgresql",
  );
  assert.ok(!safeShape.missingRequired.some((item) => item.includes("verifiably bounded key/ID predicate")));
});


test("data and file resource names or paths are never accepted as provider IDs", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/dataFormsConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    file_id: { type: "string" }, folder_id: { type: "string" }, resource_id: { type: "string" },
  }, required: [] } };
  const displayName = loaded.buildDataFormsToolArgs(
    "move file id: file_123 to destination folder: Archive",
    tool,
    "dropbox",
  );
  assert.equal(displayName.args.folder_id, undefined);
  assert.ok(displayName.missingRequired.some((item) => item.includes("destination folder ID")));
  const exactIds = loaded.buildDataFormsToolArgs(
    "move file id: file_123 destination folder id: folder_456",
    tool,
    "dropbox",
  );
  assert.equal(exactIds.args.file_id, "file_123");
  assert.equal(exactIds.args.folder_id, "folder_456");
  assert.ok(!exactIds.missingRequired.some((item) => item.includes("destination folder ID")));
});
