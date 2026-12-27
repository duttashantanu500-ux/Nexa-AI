import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("developer batch four defines the ten catalogue connectors", async () => {
  const dev = await source("src/lib/nexa/developerConnectors.ts");
  const catalog = await source("src/lib/composio/launchIntegrations.ts");
  for (const slug of [
    "github", "gitlab", "bitbucket", "jira", "linear",
    "sentry", "vercel", "netlify_mcp", "dockerhub", "postman",
  ]) {
    assert.ok(dev.includes('slug: "' + slug + '"'), slug + " developer profile missing");
    assert.ok(catalog.includes('slug: "' + slug + '"'), slug + " catalogue connector missing");
  }
  assert.ok(dev.includes('aliases: ["netlify"]'));
  assert.ok(dev.includes("DEVELOPER_BATCH_FOUR_SLUGS"));
});

test("developer provider rules protect branches, production, secrets and workspace identities", async () => {
  const dev = await source("src/lib/nexa/developerConnectors.ts");
  assert.ok(dev.includes("Never force-push, bypass branch protection"));
  assert.ok(dev.includes("Production deploys, rollbacks, domain changes"));
  assert.ok(dev.includes("Environment variables, secrets, tokens, credentials"));
  assert.ok(dev.includes("Require the exact workspace and repository"));
  assert.ok(dev.includes("Require the exact Jira project and issue key"));
  assert.ok(dev.includes("Require the exact workspace and collection/environment identifiers"));
});

test("developer intent separates drafts and code review from external operations", async () => {
  const dev = await source("src/lib/nexa/developerConnectors.ts");
  assert.ok(dev.includes("if (!explicit &&"));
  assert.ok(dev.includes('return "merge"'));
  assert.ok(dev.includes('return "deploy"'));
  assert.ok(dev.includes('return "rollback"'));
  assert.ok(dev.includes('return "run"'));
  assert.ok(dev.includes('return "read"'));
  assert.ok(dev.includes("secret and environment-variable changes are not supported"));
});

test("developer action arguments use live schema fields and require exact targets", async () => {
  const dev = await source("src/lib/nexa/developerConnectors.ts");
  assert.ok(dev.includes("Object.keys(schema.properties)"));
  assert.ok(dev.includes("schema.required.filter"));
  assert.ok(dev.includes("the exact target environment"));
  assert.ok(dev.includes("the exact deployment ID to roll back"));
  assert.ok(dev.includes("the exact pull/merge request ID or issue key"));
  assert.ok(dev.includes("the exact resource ID/key to change"));
  assert.ok(dev.includes("are never read, displayed, pasted into tool arguments"));
  assert.ok(dev.includes("function redactDeveloperOutput"));
  assert.ok(dev.includes("[REDACTED]"));
});

test("developer operations are planned with explicit approval and a preview", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  assert.ok(planner.includes("if (write && isDeveloperConnector(app.slug))"));
  assert.ok(planner.includes("scoreDeveloperTool(app.slug, text, b)"));
  assert.ok(planner.includes("buildDeveloperToolArgs(text, tool)"));
  assert.ok(planner.includes("requiresApproval: true"));
  assert.ok(planner.includes("Developer action preview:"));
  assert.ok(planner.includes("Nothing has been changed or deployed."));
});

test("developer connector chat enforces server rules and temporary code/log references", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  const page = await source("src/app/chat/[slug]/page.tsx");
  assert.ok(route.includes("developerConnectorPrompt(connector.slug)"));
  assert.ok(route.includes("isDeveloperConnector(connector.slug)"));
  assert.ok(route.includes("Reference text files are supported in CRM, AI"));
  assert.ok(route.includes("This reference appears to contain a secret or credential"));
  assert.ok(page.includes("developerConnectorPrompt(slug)"));
  assert.ok(page.includes("isDeveloperText"));
  assert.ok(page.includes("env|pem|key|crt|p12|pfx|secret|tfvars"));
  assert.ok(page.includes("This reference appears to contain a secret or credential"));
  assert.ok(page.includes("documents: (isCrmConnector(slug)"));
  assert.ok(page.includes("isCustomerSupportConnector(slug)"));
});

test("developer reads stay read-only and task status follows verified provider results", async () => {
  const read = await source("src/app/api/nexa/read-app/route.ts");
  const exec = await source("src/app/api/nexa/execute-step/route.ts");
  assert.ok(read.includes("if (isDeveloperConnector(match.toolkit))"));
  assert.ok(read.includes("Developer changes, comments, merges, pipeline runs, deployments and rollbacks"));
  assert.ok(read.includes("Secret and environment-variable values are never read or displayed"));
  assert.ok(read.includes("redactDeveloperOutput"));
  assert.ok(exec.includes("isDeveloperConnector(toolkit)"));
  assert.ok(exec.includes("const safeResult"));
  assert.ok(exec.includes("result: safeResult"));
});


test("developer draft comments and draft descriptions never become provider writes", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/developerConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  assert.equal(loaded.getDeveloperAction("draft a comment on issue id: 123"), "unknown");
  assert.equal(loaded.getDeveloperAction("create a draft PR description"), "unknown");
  assert.equal(loaded.getDeveloperAction("create a draft commit message"), "unknown");
  assert.equal(loaded.getDeveloperAction("write a pull request description"), "unknown");
  assert.equal(loaded.getDeveloperAction("prepare a Jira update"), "unknown");
  assert.equal(loaded.getDeveloperAction("add a comment to issue id: 123"), "comment");
  assert.equal(loaded.getDeveloperAction("create a pull request"), "create");
});


test("developer creates, comments and deployments require exact resource targets", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/developerConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    owner: { type: "string" }, repository: { type: "string" }, repository_id: { type: "string" },
    project_id: { type: "string" }, site_id: { type: "string" }, environment: { type: "string" },
    issue_id: { type: "string" }, body: { type: "string" },
  }, required: [] } };
  const createUnscoped = loaded.buildDeveloperToolArgs(
    "create a pull request title: Fix bug body: details",
    tool,
  );
  assert.ok(createUnscoped.missingRequired.some((item) => item.includes("exact target repository")));
  const createScoped = loaded.buildDeveloperToolArgs(
    "create a pull request owner: acme repo: api title: Fix bug body: details",
    tool,
  );
  assert.ok(!createScoped.missingRequired.some((item) => item.includes("exact target repository")));
  const comment = loaded.buildDeveloperToolArgs(
    "add a comment body: please review",
    tool,
  );
  assert.ok(comment.missingRequired.some((item) => item.includes("exact issue, pull request or merge request")));
  const deploy = loaded.buildDeveloperToolArgs(
    "deploy to production project: storefront",
    tool,
  );
  assert.ok(deploy.missingRequired.some((item) => item.includes("provider-resolved project or site ID")));
});


test("developer search queries are explicit and never copied from full instructions", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/developerConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    query: { type: "string" }, repository: { type: "string" },
    owner: { type: "string" }, title: { type: "string" }, body: { type: "string" },
    deployment_id: { type: "string" }, project_id: { type: "string" },
  }, required: [] } };
  const create = loaded.buildDeveloperToolArgs(
    "create issue owner: acme repo: api title: Bug body: fix it",
    tool,
  );
  assert.equal(create.args.query, undefined);
  const read = loaded.buildDeveloperToolArgs("search issues query: login timeout", tool);
  assert.equal(read.args.query, "login timeout");
  const rollback = loaded.buildDeveloperToolArgs(
    "rollback deployment id: dpl_123",
    tool,
  );
  assert.ok(rollback.missingRequired.some((item) => item.includes("project or site ID")));
  const scopedRollback = loaded.buildDeveloperToolArgs(
    "rollback deployment id: dpl_123 project id: prj_123",
    tool,
  );
  assert.ok(!scopedRollback.missingRequired.some((item) => item.includes("project or site ID")));
});

test("developer redaction covers nested result objects and common provider credentials", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/developerConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const input = {
    nested: {
      token: "ghp_abcdefghijklmnopqrstuvwxyz123456",
      message: "Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456",
      aws: "AKIA1234567890ABCDEF",
      text: "api_key=supersecretvalue",
      slack: ["xoxb-", "1234567890123456-abcdefghijklmnop"].join(""),
      gitlab: ["glpat-", "abcdefghijklmnopqrstuvwxyz123456"].join(""),
      npm: ["npm_", "abcdefghijklmnopqrstuvwxyz1234567890"].join(""),
      google: ["GOCSPX-", "abcdefghijklmnop123456"].join(""),
    },
    rows: [{ password: "plain-text-secret" }],
  };
  const safe = loaded.redactDeveloperOutput(input);
  assert.equal(safe.nested.token, "[REDACTED]");
  assert.match(safe.nested.message, /\[REDACTED\]/);
  assert.match(safe.nested.aws, /\[REDACTED AWS KEY\]/);
  assert.match(safe.nested.text, /\[REDACTED\]/);
  assert.match(safe.nested.slack, /\\[REDACTED TOKEN\\]/);
  assert.match(safe.nested.gitlab, /\\[REDACTED TOKEN\\]/);
  assert.match(safe.nested.npm, /\\[REDACTED TOKEN\\]/);
  assert.match(safe.nested.google, /\\[REDACTED TOKEN\\]/);
  assert.equal(safe.rows[0].password, "[REDACTED]");
});


test("developer exact ID parser recognizes project and deployment scopes", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/developerConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    deployment_id: { type: "string" }, project_id: { type: "string" }, environment: { type: "string" },
  }, required: [] } };
  const rollback = loaded.buildDeveloperToolArgs(
    "rollback deployment id: dpl_123 project id: prj_123",
    tool,
  );
  assert.equal(rollback.args.deployment_id, "dpl_123");
  assert.equal(rollback.args.project_id, "prj_123");
  assert.equal(rollback.missingRequired.length, 0);
});


test("developer reads require an exact workspace, repository or project scope", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/developerConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    query: { type: "string" }, owner: { type: "string" }, repository: { type: "string" },
  }, required: [] } };
  const unscoped = loaded.buildDeveloperToolArgs("search issues query: login timeout", tool);
  assert.ok(unscoped.missingRequired.some((item) => item.includes("exact workspace/repository or project/site scope")));
  const scoped = loaded.buildDeveloperToolArgs(
    "search issues owner: acme repo: api query: login timeout",
    tool,
  );
  assert.equal(scoped.args.owner, "acme");
  assert.equal(scoped.args.repository, "api");
  assert.ok(!scoped.missingRequired.some((item) => item.includes("exact workspace/repository or project/site scope")));
});
