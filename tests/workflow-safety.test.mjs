import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";

function compileModule(source, requireImpl = () => { throw new Error("Unexpected import"); }) {
  const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
  const module = { exports: {} };
  const context = {
    module, exports: module.exports, require: requireImpl,
    Date, JSON, Object, Array, Number, String, Boolean, Promise, Set,
  };
  vm.runInNewContext(js, context);
  return module.exports;
}

function stable(value) {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + stable(value[k])).join(",") + "}";
  return JSON.stringify(value);
}

function fakeAdminDb(initialStep) {
  const task = { id: "task-1", user_id: "user-1", status: "pending" };
  const step = { ...initialStep };
  return {
    state: { task, step },
    from(table) {
      let operation = "select";
      let payload = null;
      const filters = [];
      const query = {
        select() { return query; },
        update(value) { operation = "update"; payload = value; return query; },
        eq(key, value) { filters.push({ key, value, mode: "eq" }); return query; },
        ilike(key, value) { filters.push({ key, value, mode: "ilike" }); return query; },
        in(key, value) { filters.push({ key, value, mode: "in" }); return query; },
        async maybeSingle() {
          const row = table === "nexa_tasks" ? task : step;
          const matches = filters.every(({ key, value, mode }) => {
            if (mode === "in") return value.includes(row[key]);
            if (mode === "ilike") return String(row[key] || "").toLowerCase() === String(value).toLowerCase();
            if (key === "args") return stable(row[key] || {}) === stable(value || {});
            return row[key] === value;
          });
          if (!matches) return { data: null, error: null };
          if (operation === "update") {
            Object.assign(row, payload);
            return { data: { task_id: row.task_id, id: row.id }, error: null };
          }
          if (table === "nexa_tasks") return { data: { status: row.status }, error: null };
          return { data: { ...row }, error: null };
        },
      };
      return query;
    },
  };
}

async function loadTaskStore(step) {
  const db = fakeAdminDb(step);
  const source = await readFile(new URL("../src/lib/nexa/taskStore.ts", import.meta.url), "utf8");
  const mod = compileModule(source, (id) => {
    if (id === "@/lib/billing") return { adminDb: () => db };
    throw new Error("Unexpected import: " + id);
  });
  return { ...mod, db };
}

test("write actions require approval and a saved plan", async () => {
  const source = await readFile(new URL("../src/lib/nexa/actionSafety.ts", import.meta.url), "utf8");
  const { isWriteActionSlug } = compileModule(source);
  assert.equal(isWriteActionSlug("SLACK_SEND_MESSAGE"), true);
  assert.equal(isWriteActionSlug("notion.pages.create"), true);
  assert.equal(isWriteActionSlug("google_drive_files_list"), false);
  assert.equal(isWriteActionSlug(""), false);
});

test("an approval can be recorded once and consumed once", async () => {
  const args = { channel: "general", text: "hello" };
  const store = await loadTaskStore({
    task_id: "task-1", user_id: "user-1", step_index: 0,
    tool_slug: "SLACK_SEND_MESSAGE", toolkit: "slack", args,
    status: "pending", requires_approval: true, read_only: false,
  });
  const params = { userId: "user-1", taskId: "task-1", stepIndex: 0, toolSlug: "SLACK_SEND_MESSAGE", toolkit: "slack", args };
  assert.equal(await store.approvePersistedPlanStep(params), true);
  assert.equal(await store.approvePersistedPlanStep(params), false);
  assert.equal(await store.isPersistedPlanStepMatch(params), true);
  const [first, second] = await Promise.all([
    store.claimPersistedPlanStep(params),
    store.claimPersistedPlanStep(params),
  ]);
  assert.deepEqual([first, second].sort(), [false, true]);
  assert.equal(store.db.state.step.status, "running");
  assert.equal(await store.claimPersistedPlanStep(params), false);
});

test("approval is rejected when any saved action detail differs", async () => {
  const store = await loadTaskStore({
    task_id: "task-1", user_id: "user-1", step_index: 0,
    tool_slug: "SLACK_SEND_MESSAGE", toolkit: "slack", args: { channel: "general", text: "hello" },
    status: "pending", requires_approval: true, read_only: false,
  });
  const wrong = { userId: "user-1", taskId: "task-1", stepIndex: 0, toolSlug: "SLACK_SEND_MESSAGE", toolkit: "slack", args: { channel: "general", text: "different" } };
  assert.equal(await store.approvePersistedPlanStep(wrong), false);
  assert.equal(store.db.state.step.status, "pending");
});

test("a read-only saved step can only be claimed by one concurrent request", async () => {
  const store = await loadTaskStore({
    task_id: "task-1", user_id: "user-1", step_index: 0,
    tool_slug: "GMAIL_LIST_MESSAGES", toolkit: "gmail", args: {},
    status: "pending", requires_approval: false, read_only: true,
  });
  const params = { userId: "user-1", taskId: "task-1", stepIndex: 0, toolSlug: "GMAIL_LIST_MESSAGES", toolkit: "gmail" };
  const [first, second] = await Promise.all([
    store.claimPersistedReadStep(params),
    store.claimPersistedReadStep(params),
  ]);
  assert.deepEqual([first, second].sort(), [false, true]);
  assert.equal(store.db.state.step.status, "running");
});
