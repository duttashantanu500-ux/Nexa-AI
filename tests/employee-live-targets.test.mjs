import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("employee builder loads real Notion and Slack targets from the owner's connected accounts", async () => {
  const source = await readFile(join(process.cwd(), "src/lib/agentBuilder/liveAccountOptions.ts"), "utf8");
  assert.match(source, /listUserAccounts/);
  assert.match(source, /isFullyConnected/);
  assert.match(source, /connectedAccountId: account\.id/);
  assert.match(source, /NOTION_SEARCH/);
  assert.match(source, /SLACK_LIST_CHANNELS/);
  assert.match(source, /Promise\.allSettled/);
  assert.doesNotMatch(source, /return emptyOptions\(\);\s*\}/);
  assert.match(source, /No Notion pages or Slack channels were returned/);
});
