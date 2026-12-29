import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("standalone hiring routes redirect to the AI Team chat", async () => {
  const hire = await readFile("src/app/hire/page.tsx", "utf8");
  const create = await readFile("src/app/agents/new/page.tsx", "utf8");
  assert.match(hire, /redirect\(["\']\/agents["\']\)/);
  assert.match(create, /redirect\(["\']\/agents["\']\)/);
});

test("navigation exposes AI Team instead of a separate Hire page", async () => {
  const shell = await readFile("src/components/AppShell.tsx", "utf8");
  const team = await readFile("src/app/agents/page.tsx", "utf8");
  assert.match(shell, /href: ["\']\/agents["\'], label: ["\']AI Team["\']/);
  assert.doesNotMatch(shell, /href: ["\']\/hire["\']/);
  assert.doesNotMatch(team, /\/agents\/new|Hiring Desk/);
});

test("workforce chat navigates immediately without artificial route timers", async () => {
  const chat = await readFile("src/components/WorkforceChat.tsx", "utf8");
  assert.doesNotMatch(chat, /setTimeout\s*\(/);
  assert.doesNotMatch(chat, /\/agents\/new|Hiring Desk/);
});
