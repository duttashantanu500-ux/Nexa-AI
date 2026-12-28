import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Nexa employee chat defaults use currently supported provider model IDs", async () => {
  const route = await readFile("src/app/api/nexa/chat/route.ts", "utf8");
  assert.ok(route.includes('process.env.GEMINI_MODEL || "gemini-3.8-flash"'));
  assert.ok(route.includes('process.env.GROQ_MODEL || "openai/gpt-oss-120b"'));
  assert.ok(route.includes('process.env.OPENROUTER_MODEL || "google/gemini-3.8-flash"'));
  assert.ok(!route.includes("gemini-2.0-flash"));
  assert.ok(!route.includes("llama-3.3-70b-versatile"));
});

test("explicit provider model environment overrides remain supported", async () => {
  const route = await readFile("src/app/api/nexa/chat/route.ts", "utf8");
  for (const key of ["GEMINI_MODEL", "GROQ_MODEL", "OPENROUTER_MODEL", "OPENAI_MODEL"]) {
    assert.ok(route.includes("process.env." + key), key + " override was removed");
  }
});

test("Instagram connector instructions are separated by real newlines", async () => {
  const route = await readFile("src/app/api/nexa/chat/route.ts", "utf8");
  assert.ok(route.includes('"\\n\\nInstagram-specific rules:'));
  assert.ok(!route.includes('"\\\\n\\\\nInstagram-specific rules:'));
});
