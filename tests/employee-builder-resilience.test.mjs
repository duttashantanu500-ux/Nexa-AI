import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("employee builder bounds provider attempts so outages reach local fallback promptly", async () => {
  const client = await source("src/lib/agentBuilder/modelClients.ts");
  const builder = await source("src/lib/agentBuilder/complete.ts");
  assert.match(client, /timeoutMs\?: number/);
  assert.match(client, /params\.timeoutMs \|\| 28000/);
  assert.match(client, /params\.timeoutMs \|\| 45000/);
  assert.match(builder, /timeoutMs: 9000/);
  assert.match(builder, /timeoutMs: 12000/);
  assert.ok(builder.includes('localFallbackProposal(lastUser?.content || ""'));
});
