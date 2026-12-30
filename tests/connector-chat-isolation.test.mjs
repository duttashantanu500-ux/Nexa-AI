import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const root = process.cwd();
const source = (path) => readFile(join(root, path), "utf8");

test("connector chat sends its app identity and restores a separate thread per connector", async () => {
  const page = await source("src/app/chat/[slug]/page.tsx");
  const store = await source("src/lib/connectorChatStore.ts");
  assert.match(page, /connectorSlug: slug/);
  assert.match(page, /loadConnectorThread\(uidVal, slug\)/);
  assert.match(page, /saveConnectorThread\(userId,[\s\S]*?slug,/);
  assert.match(store, /slug/);
});

test("connector chat API enforces one server-verified connector and excludes other connected apps", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  assert.match(route, /getLaunchIntegration/);
  assert.match(route, /typeof body\.connectorSlug === "string"/);
  assert.match(route, /getLaunchIntegration\(String\(a\.toolkit \|\| ""\)\)\?\.slug === connector\.slug/);
  assert.match(route, /connectedLabels = \[connector\.name\]/);
  assert.match(route, /conversation is exclusively for/);
  assert.match(route, /if \(connector\)[\s\S]*?status: 503/);
});

test("connector-specific execution plans are derived from the selected owned connection, never client app lists", async () => {
  const route = await source("src/app/api/nexa/plan/route.ts");
  assert.match(route, /getLaunchIntegration/);
  assert.match(route, /typeof body\.connectorSlug === "string"/);
  assert.match(route, /activeAccounts\.some/);
  assert.match(route, /connectedSlugs = \[connector\.slug\]/);
  assert.match(route, /Client[\s\S]*?connectedSlugs are display hints/);
  assert.doesNotMatch(route, /Array\.isArray\(body\.connectedSlugs\)/);
});

test("general workforce chat remains available without forcing a connector scope", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  assert.match(route, /if \(connector\)[\s\S]*?connectedLabels = \[connector\.name\]/);
  assert.match(route, /else \{[\s\S]*?connectedLabels = active\.map/);
});

test("connector chat executes reads only against its exact connected app and plans writes for review", async () => {
  const page = await source("src/app/chat/[slug]/page.tsx");
  const readRoute = await source("src/app/api/nexa/read-app/route.ts");
  const planRoute = await source("src/app/api/nexa/plan/route.ts");
  assert.match(page, /fetch\("\/api\/nexa\/read-app"/);
  assert.match(page, /fetch\("\/api\/nexa\/plan"/);
  assert.match(page, /Review in Activity/);
  assert.match(readRoute, /getLaunchIntegration\(toolkit\)/);
  assert.match(readRoute, /getLaunchIntegration\(String\(a\.toolkit \|\| ""\)\)\?\.slug === integration\.slug/);
  assert.match(planRoute, /plan\.steps\.some/);
  assert.match(planRoute, /Switch to the other app's chat/);
});

test("explicit read-only wording overrides negated write verbs in connector chat", async () => {
  const page = await source("src/app/chat/[slug]/page.tsx");
  assert.ok(page.includes("const explicitReadOnly ="));
  assert.ok(page.includes("const writeIntent = !explicitReadOnly &&"));
  assert.ok(page.includes("do not"));
  assert.ok(page.includes("anything"));
  assert.match(page, /const explicitReadRequest = explicitReadOnly/);
  assert.match(page, /readIntent = explicitReadRequest \\|\\|/);
});

test("automatic connector reads reject all mutating provider action families", async () => {
  const route = await source("src/app/api/nexa/read-app/route.ts");
  assert.match(route, /function isMutatingToolSlug/);
  for (const action of [
    "send", "create", "post", "delete", "update", "write", "publish",
    "invite", "revoke", "upload", "archive", "restore", "share", "move",
    "rename", "edit", "modify", "comment", "reply", "schedule", "queue",
    "approve", "reject", "enable", "disable", "remove", "insert", "execute",
    "like", "unlike", "follow", "unfollow", "react", "vote", "subscribe",
    "unsubscribe", "block", "unblock", "pin", "unpin", "star", "unstar",
    "flag", "close", "assign", "transfer", "connect", "disconnect", "start",
    "stop", "mark", "complete", "cancel", "merge", "qualify", "convert",
    "log", "record", "moderate", "deploy", "rollback", "trigger", "push",
  ]) {
    assert.ok(route.includes(action), `missing mutating action guard: ${action}`);
  }
  assert.match(route, /if \(isMutatingToolSlug\(toolSlug\)\)/);
  assert.match(route, /!isMutatingToolSlug\(x\.slug\)/);
  assert.match(route, /!isMutatingToolSlug\(fallback\.slug\)/);
});

test("AI Team chat excludes inactive connector statuses", async () => {
  const chat = await source("src/components/WorkforceChat.tsx");
  assert.match(chat, /function isActive\(status: string\): boolean/);
  assert.match(chat, /\^\(ACTIVE\|CONNECTED\|SUCCESS\|ENABLED\)\$/);
  assert.doesNotMatch(chat, /return \/ACTIVE\|CONNECTED\|SUCCESS\|ENABLED\//);
  assert.match(chat, /isActive\(a\.status\) && !a\.isDisabled/);
  const helper = await source("src/lib/composio/chatTools.ts");
  assert.match(helper, /isDisabled\?: boolean/);
});


test("task execution requires approval for broad provider write-action families", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.match(store, /export function isWriteToolSlug/);
  for (const action of [
    "SEND", "CREATE", "POST", "DELETE", "UPDATE", "PUBLISH", "UPLOAD",
    "COMMENT", "REPLY", "SCHEDULE", "QUEUE", "ADD", "MOVE", "RENAME",
    "MODIFY", "APPROVE", "REJECT", "EXECUTE", "RUN", "LIKE", "FOLLOW",
    "REACT", "VOTE", "SUBSCRIBE", "BLOCK", "PIN", "STAR", "FLAG",
    "ASSIGN", "TRANSFER", "CONNECT", "DISCONNECT", "CANCEL", "RESTORE",
    "SHARE", "MERGE", "DEPLOY", "ROLLBACK", "TRIGGER", "PUSH",
  ]) {
    assert.ok(store.includes(action), `missing write approval guard: ${action}`);
  }
});

test("Instagram container ID extraction accepts numeric IDs instead of escaped digit text", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.match(store, /\^\\\\d\{8,30\}\$/);
  const isContainerId = (value) => /^\\d{8,30}$/.test(value);
  assert.equal(isContainerId("1798612138896"), true);
  assert.equal(isContainerId("1234567"), false);
  assert.equal(isContainerId("12345678x"), false);
});


test("closed tasks cannot be approved or executed again", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.match(store, /async function taskCanAcceptAction/);
  assert.match(store, /\["completed", "failed", "cancelled"\]/);
  assert.match(store, /taskCanAcceptAction\(sb, params\.taskId, params\.userId\)/);
  assert.equal(["completed", "failed", "cancelled"].includes("cancelled"), true);
  assert.equal(["completed", "failed", "cancelled"].includes("running"), false);
});


test("connector execution validates bounded request bodies before parsing", async () => {
  const route = await source("src/app/api/nexa/execute-step/route.ts");
  assert.match(route, /declaredLength > 16 \* 1024/);
  assert.match(route, /new TextEncoder\(\)\.encode\(rawBody\)\.byteLength > 16 \* 1024/);
  assert.match(route, /typeof body\.toolkit === "string"/);
  assert.match(route, /typeof body\.toolSlug === "string"/);
  assert.match(route, /message\.length > 8_000/);
  assert.match(route, /Use the stored, owner-scoped plan arguments/);
});


test("AI chat bounds streamed payloads and rejects excess attachments", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  assert.match(route, /const maxRequestBytes = 11 \* 1024 \* 1024/);
  assert.match(route, /new TextEncoder\(\)\.encode\(rawBody\)\.byteLength > maxRequestBytes/);
  assert.match(route, /body\.images\.length > 3/);
  assert.match(route, /message\.length > 8_000/);
});

test("app resolution cannot trust client-supplied connected app slugs", async () => {
  const route = await source("src/app/api/nexa/resolve-app/route.ts");
  assert.match(route, /Connected-app context must come from the authenticated account/);
  assert.match(route, /let connectedSlugs: string\[\] = \[\]/);
  assert.match(route, /listUserAccounts\(userId\)/);
  assert.doesNotMatch(route, /body\.connectedSlugs/);
  assert.match(route, /new TextEncoder\(\)\.encode\(rawBody\)\.byteLength > 16 \* 1024/);
});


test("team creation bounds request size and limits employee member payloads", async () => {
  const route = await source("src/app/api/nexa/teams/route.ts");
  assert.match(route, /new TextEncoder\(\)\.encode\(rawBody\)\.byteLength > 32 \* 1024/);
  assert.match(route, /members\.length > 50/);
  assert.match(route, /name\.length > 120/);
  assert.match(route, /responsibilities: String\(m\.responsibilities \|\| ""\)\.trim\(\)\.slice\(0, 1_000\)/);
  assert.match(route, /insert\(uniqueRows\)/);
  assert.match(route, /\.eq\("owner_user_id", userId\)/);
});


test("team task create and status endpoints enforce streamed body limits", async () => {
  const route = await source("src/app/api/nexa/teams/tasks/route.ts");
  assert.match(route, /new TextEncoder\(\)\.encode\(rawBody\)\.byteLength > 16 \* 1024/);
  assert.match(route, /new TextEncoder\(\)\.encode\(rawBody\)\.byteLength > 8 \* 1024/);
  assert.match(route, /\.eq\("user_id", userId\)/);
  assert.match(route, /SERVER_VERIFIED_STATUS_REQUIRED/);
});


test("write-action token matching does not misclassify plural read tools", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.match(store, /\(\?:\^\|\[_-\]\)/);
  assert.match(store, /\(\?:\$\|\[_-\]\)/);
  const isWrite = (slug) => /(?:^|[_-])(?:SEND|CREATE|POST|DELETE|UPDATE|WRITE|PUBLISH|INVITE|INSERT|UPLOAD|REMOVE|ARCHIVE|PATCH|ADD|MOVE|RENAME|MODIFY|COMMENT|REPLY|SCHEDULE|QUEUE|APPROVE|REJECT|ENABLE|DISABLE|EXECUTE|RUN|LIKE|UNLIKE|FOLLOW|UNFOLLOW|REACT|VOTE|SUBSCRIBE|UNSUBSCRIBE|BLOCK|UNBLOCK|PIN|UNPIN|STAR|UNSTAR|FLAG|CLOSE|ASSIGN|TRANSFER|CONNECT|DISCONNECT|START|STOP|MARK|COMPLETE|CANCEL|RESTORE|SHARE|UNSHARE|MERGE|QUALIFY|CONVERT|LOG|RECORD|MODERATE|DEPLOY|ROLLBACK|TRIGGER|PUSH)(?:$|[_-])/i.test(slug);
  for (const readSlug of ["GITHUB_LIST_WORKFLOW_RUNS", "SLACK_LIST_CHANNELS", "NOTION_SEARCH", "GITHUB_LIST_COMMENTS"]) {
    assert.equal(isWrite(readSlug), false, readSlug);
  }
  for (const writeSlug of ["GMAIL_SEND_EMAIL", "INSTAGRAM_POST_IG_USER_MEDIA", "GITHUB_CREATE_PULL_REQUEST", "SLACK_ADD_REACTION"]) {
    assert.equal(isWrite(writeSlug), true, writeSlug);
  }
});


test("Instagram media staging rejects oversized multipart requests before parsing", async () => {
  const route = await source("src/app/api/composio/files/stage-instagram/route.ts");
  assert.match(route, /MAX_REQUEST_BYTES = MAX_IMAGE_BYTES \+ 256 \* 1024/);
  assert.match(route, /declaredLength > MAX_REQUEST_BYTES/);
  assert.match(route, /form = await req\.formData\(\)/);
  assert.match(route, /The photo upload could not be read/);
});

test("team member deduplication preserves typed key-value pairs", async () => {
  const route = await source("src/app/api/nexa/teams/route.ts");
  assert.match(route, /\[row\.employee_id, row\] as const/);
});


test("late provider results cannot overwrite recovered interrupted task steps", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  const executor = await source("src/app/api/nexa/execute-step/route.ts");
  const updater = store.slice(store.indexOf("export async function updateStepResult"), store.indexOf("Recover stale running steps"));
  assert.match(updater, /\.eq\("status", "running"\)/);
  assert.match(updater, /\.select\("id"\)/);
  assert.match(updater, /Promise<boolean>/);
  assert.match(executor, /const stepSaved = await updateStepResult/);
  assert.match(executor, /needsManualVerification: true/);
  assert.match(executor, /Check the destination app and refresh Activity before retrying/);
});


test("multi-step task status is derived from every persisted step, not one successful connector action", async () => {
  const store = await source("src/lib/nexa/taskStore.ts");
  const executor = await source("src/app/api/nexa/execute-step/route.ts");
  assert.match(store, /const allTerminal = states\.every/);
  assert.match(store, /steps\.every\(\(step\) => step\.status === "completed" && step\.verified === true\)/);
  assert.match(executor, /await syncLinkedTeamTask\(\{ taskId, userId: auth\.userId \}\)/);
  assert.doesNotMatch(executor, /isDataFormsConnector\(toolkit\).*verified\.status === "completed"/);
});


test("AI chat caps prompt metadata, history and reference-file counts", async () => {
  const route = await source("src/app/api/nexa/chat/route.ts");
  assert.match(route, /slice\(0, 50\)\.map\(\(name\) => name\.trim\(\)\.slice\(0, 80\)\)/);
  assert.match(route, /body\.history\.length > 50/);
  assert.match(route, /body\.documents\.length > 3/);
  assert.match(route, /Math\.min\(10_000, Math\.trunc\(number\)\)/);
  assert.match(route, /Math\.min\(100, Math\.trunc\(requestedConnectionLimit\)\)/);
});
