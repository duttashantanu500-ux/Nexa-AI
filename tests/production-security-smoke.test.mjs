import test from "node:test";
import assert from "node:assert/strict";

const base = process.env.NEXA_PRODUCTION_URL;

test("live production rejects unauthenticated account and execution requests", { skip: !base }, async () => {
  const cases = [
    ["GET", "/api/composio/connections?userId=test"],
    ["GET", "/api/nexa/teams?userId=test"],
    ["GET", "/api/nexa/teams/tasks?userId=test"],
    ["GET", "/api/connections/live-options?userId=test"],
    ["GET", "/api/agents"],
    ["POST", "/api/workflows/run"],
    ["POST", "/api/nexa/execute-step"],
    ["POST", "/api/composio/execute"],
    ["POST", "/api/nexa/plan"],
    ["POST", "/api/nexa/teams"],
    ["POST", "/api/composio/connect"],
  ];

  for (const [method, path] of cases) {
    const response = await fetch(new URL(path, base), {
      method,
      headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
      body: method === "POST" ? "{}" : undefined,
      redirect: "manual",
      cache: "no-store",
    });
    assert.equal(
      response.status,
      401,
      `${method} ${path} should reject unauthenticated requests; received ${response.status}`
    );
  }
});

test("live production blocks the legacy public Composio diagnostic", { skip: !base }, async () => {
  const response = await fetch(new URL("/api/composio/debug-connect", base), {
    method: "GET",
    redirect: "manual",
    cache: "no-store",
  });
  assert.equal(response.status, 403);
});

test("live production blocks unauthenticated disconnect and internal diagnostics", { skip: !base }, async () => {
  const disconnect = await fetch(new URL("/api/composio/disconnect", base), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    redirect: "manual",
    cache: "no-store",
  });
  assert.equal(disconnect.status, 403);

  const diagnostics = await fetch(new URL("/api/connections/storage-health", base), {
    method: "GET",
    redirect: "manual",
    cache: "no-store",
  });
  assert.equal(diagnostics.status, 403);
});
