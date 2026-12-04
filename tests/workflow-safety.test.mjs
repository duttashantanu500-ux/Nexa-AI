import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";

function compileModule(source, requireImpl = () => { throw new Error("Unexpected import"); }) {
  const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
  const mod = { exports: {} };
  const context = {
    module: mod, exports: mod.exports, require: requireImpl,
    Date, JSON, Object, Array, Number, String, Boolean, Promise, Set,
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role" } },
  };
  vm.runInNewContext(js, context);
  return mod.exports;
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


function fakeRecoveryDb(initialSteps) {
  const task = { id: "task-1", user_id: "user-1", status: "running" };
  const steps = initialSteps.map(step => ({ ...step }));
  const matches = (row, filters) => filters.every(({ key, value, mode }) => {
    if (mode === "lt") return String(row[key] || "") < String(value);
    if (mode === "in") return value.includes(row[key]);
    return row[key] === value;
  });
  return {
    state: { task, steps },
    from(table) {
      let operation = "select";
      let payload = null;
      const filters = [];
      let maxRows = Infinity;
      const execute = () => {
        const rows = table === "nexa_tasks" ? [task] : steps;
        const selected = rows.filter(row => matches(row, filters)).slice(0, maxRows);
        if (operation === "update") {
          selected.forEach(row => Object.assign(row, payload));
          return { data: selected, error: null };
        }
        return { data: selected, error: null };
      };
      const query = {
        select() { return query; },
        update(value) { operation = "update"; payload = value; return query; },
        eq(key, value) { filters.push({ key, value }); return query; },
        lt(key, value) { filters.push({ key, value, mode: "lt" }); return query; },
        in(key, value) { filters.push({ key, value, mode: "in" }); return query; },
        limit(value) { maxRows = value; return query; },
        async maybeSingle() {
          const result = execute();
          return { data: result.data[0] || null, error: null };
        },
        then(resolve, reject) { return Promise.resolve(execute()).then(resolve, reject); },
      };
      return query;
    },
  };
}


function fakeAgentRunDb(initialRuns) {
  const runs = initialRuns.map(run => ({ ...run }));
  return {
    state: { runs },
    from(table) {
      let operation = "select";
      let payload = null;
      const filters = [];
      let maxRows = Infinity;
      const execute = () => {
        const rows = table === "nexa_runs" ? runs : [];
        const selected = rows.filter(row => filters.every(({ key, value, mode }) => {
          if (mode === "lt") return String(row[key] || "") < String(value);
          return row[key] === value;
        })).slice(0, maxRows);
        if (operation === "update") selected.forEach(row => Object.assign(row, payload));
        return { data: selected, error: null };
      };
      const query = {
        select() { return query; },
        update(value) { operation = "update"; payload = value; return query; },
        eq(key, value) { filters.push({ key, value }); return query; },
        lt(key, value) { filters.push({ key, value, mode: "lt" }); return query; },
        limit(value) { maxRows = value; return query; },
        async maybeSingle() { return { data: execute().data[0] || null, error: null }; },
        then(resolve, reject) { return Promise.resolve(execute()).then(resolve, reject); },
      };
      return query;
    },
  };
}


function fakeJobQueueDb(initialJobs) {
  const jobs = initialJobs.map(job => ({ ...job }));
  return {
    state: { jobs },
    from(table) {
      let operation = "select";
      let payload = null;
      const filters = [];
      let maxRows = Infinity;
      const execute = () => {
        const rows = table === "job_queue" ? jobs : [];
        const selected = rows.filter(row => filters.every(({ key, value, mode }) => {
          if (mode === "lt") return String(row[key] || "") < String(value);
          return row[key] === value;
        })).slice(0, maxRows);
        if (operation === "update") selected.forEach(row => Object.assign(row, payload));
        return { data: selected, error: null };
      };
      const query = {
        select() { return query; },
        update(value) { operation = "update"; payload = value; return query; },
        eq(key, value) { filters.push({ key, value }); return query; },
        lt(key, value) { filters.push({ key, value, mode: "lt" }); return query; },
        limit(value) { maxRows = value; return query; },
        async maybeSingle() { return { data: execute().data[0] || null, error: null }; },
        then(resolve, reject) { return Promise.resolve(execute()).then(resolve, reject); },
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
  const { isWriteActionSlug, requiresApprovalForAction, normalizePlannedAction } = compileModule(source);
  assert.equal(isWriteActionSlug("SLACK_SEND_MESSAGE"), true);
  assert.equal(isWriteActionSlug("notion.pages.create"), true);
  assert.equal(isWriteActionSlug("google_drive_files_list"), false);
  assert.equal(isWriteActionSlug(""), false);
  assert.equal(requiresApprovalForAction("SLACK_SEND_MESSAGE"), true);
  assert.equal(requiresApprovalForAction("GMAIL_LIST_MESSAGES"), false);
  assert.equal(requiresApprovalForAction("GMAIL_LIST_MESSAGES", true), true);
  assert.equal(JSON.stringify(normalizePlannedAction({ toolSlug: "SLACK_SEND_MESSAGE", readOnly: true, requiresApproval: false })), JSON.stringify({ toolSlug: "SLACK_SEND_MESSAGE", readOnly: false, requiresApproval: true }));
  assert.equal(JSON.stringify(normalizePlannedAction({ toolSlug: "GMAIL_LIST_MESSAGES", readOnly: true, requiresApproval: false })), JSON.stringify({ toolSlug: "GMAIL_LIST_MESSAGES", readOnly: true, requiresApproval: false }));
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

test("interrupted read-only steps return to pending for safe recovery", async () => {
  const db = fakeRecoveryDb([{
    task_id: "task-1", user_id: "user-1", step_index: 0,
    status: "running", read_only: true,
    started_at: new Date(Date.now() - 10 * 60_000).toISOString(),
  }]);
  const source = await readFile(new URL("../src/lib/nexa/taskStore.ts", import.meta.url), "utf8");
  const store = compileModule(source, id => {
    if (id === "@/lib/billing") return { adminDb: () => db };
    throw new Error("Unexpected import: " + id);
  });
  const result = await store.recoverInterruptedTaskSteps(5);
  assert.equal(result.retriedReads, 1);
  assert.equal(result.stoppedWrites, 0);
  assert.equal(db.state.steps[0].status, "pending");
  assert.equal(db.state.steps[0].started_at, null);
  assert.equal(db.state.task.status, "pending");
});

test("interrupted write actions stop for review and are never replayed", async () => {
  const db = fakeRecoveryDb([{
    task_id: "task-1", user_id: "user-1", step_index: 0,
    status: "running", read_only: false,
    started_at: new Date(Date.now() - 10 * 60_000).toISOString(),
  }]);
  const source = await readFile(new URL("../src/lib/nexa/taskStore.ts", import.meta.url), "utf8");
  const store = compileModule(source, id => {
    if (id === "@/lib/billing") return { adminDb: () => db };
    throw new Error("Unexpected import: " + id);
  });
  const result = await store.recoverInterruptedTaskSteps(5);
  assert.equal(result.retriedReads, 0);
  assert.equal(result.stoppedWrites, 1);
  assert.equal(db.state.steps[0].status, "failed");
  assert.match(db.state.steps[0].error, /check the connected app/i);
  assert.equal(db.state.task.status, "partial");
});


test("interrupted scheduled runs are marked failed and never replayed", async () => {
  const db = fakeAgentRunDb([{
    id: "run-1",
    trigger_source: "manual",
    status: "running",
    started_at: new Date(Date.now() - 10 * 60_000).toISOString(),
  }]);
  const source = await readFile(new URL("../src/lib/serverAgents.ts", import.meta.url), "utf8");
  const mod = compileModule(source, id => {
    if (id === "@supabase/supabase-js") return { createClient: () => db };
    throw new Error("Unexpected import: " + id);
  });
  assert.equal(await mod.recoverInterruptedAgentRuns(5), 1);
  assert.equal(db.state.runs[0].status, "failed");
  assert.ok(db.state.runs[0].ended_at);
  assert.match(db.state.runs[0].summary, /check the connected app/i);
  assert.equal(await mod.recoverInterruptedAgentRuns(5), 0);
});


test("stale background research jobs retry safely and stop at the attempt limit", async () => {
  const old = new Date(Date.now() - 10 * 60_000).toISOString();
  const db = fakeJobQueueDb([
    { id: "job-retry", status: "running", attempts: 1, max_attempts: 3, locked_at: old },
    { id: "job-stop", status: "running", attempts: 3, max_attempts: 3, locked_at: old },
  ]);
  const source = await readFile(new URL("../src/lib/serverMissions.ts", import.meta.url), "utf8");
  const mod = compileModule(source, id => {
    if (id === "@supabase/supabase-js") return { createClient: () => db };
    throw new Error("Unexpected import: " + id);
  });
  assert.equal(JSON.stringify(await mod.recoverStaleJobs(5)), JSON.stringify({ retried: 1, stopped: 1 }));
  assert.equal(db.state.jobs[0].status, "retry");
  assert.equal(db.state.jobs[1].status, "failed");
  assert.equal(await mod.recoverStaleJobs(5).then(JSON.stringify), JSON.stringify({ retried: 0, stopped: 0 }));
});
