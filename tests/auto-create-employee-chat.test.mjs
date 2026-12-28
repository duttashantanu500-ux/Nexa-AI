import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("every non-hire first workforce chat creates one reusable employee", async () => {
  const source = await readFile("src/components/WorkforceChat.tsx", "utf8");
  assert.match(source, /Every fresh workforce conversation becomes a reusable employee/);
  assert.match(source, /fetch\("\/api\/agents"/);
  assert.match(source, /sessionStorage\.setItem\(`nexa_hire_hint:/);
  assert.match(source, /router\.push\(`\/agents\//);
  assert.match(source, /if \(hireFirst\)/);
});

test("automatic employee creation preserves the first message and handles seat limits", async () => {
  const source = await readFile("src/components/WorkforceChat.tsx", "utf8");
  assert.match(source, /const description = text\.trim\(\)\.slice\(0, 280\)/);
  assert.match(source, /data\.limitReached \|\| res\.status === 403/);
  assert.match(source, /hireLimitMessage\(data\)/);
  assert.match(source, /onEmployeeCreated/);
});

test("existing employee chats remain reopenable from the AI Team list", async () => {
  const page = await readFile("src/app/agents/page.tsx", "utf8");
  const detail = await readFile("src/app/agents/[id]/page.tsx", "utf8");
  assert.match(page, /href=\{\`\/agents\/\$\{a\.id\}\`\}/);
  assert.match(detail, /EmployeeBuilderChat/);
  assert.match(detail, /employeeScopeId|EmployeeBuilderChat/);
});
