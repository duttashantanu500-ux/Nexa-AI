import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("Instagram photo uploads are authenticated, JPEG-only, size-limited, and staged through Composio", async () => {
  const route = await source("src/app/api/composio/files/stage-instagram/route.ts");
  const signer = await source("src/lib/composio/stagedInstagramMedia.ts");
  assert.match(route, /requireAuthUser/);
  assert.match(route, /toolkit_slug: "instagram"/);
  assert.match(route, /tool_slug: "INSTAGRAM_POST_IG_USER_MEDIA"/);
  assert.match(route, /createHash\("md5"\)/);
  assert.match(route, /candidate\.type !== "image\/jpeg"/);
  assert.match(route, /MAX_IMAGE_BYTES = 4 \* 1024 \* 1024/);
  assert.match(route, /method: "PUT"/);
  assert.match(route, /instagramConnected/);
  assert.match(signer, /createHmac\("sha256"/);
  assert.match(signer, /payload\.userId !== userId/);
  assert.match(signer, /payload\.expiresAt < Date\.now\(\)/);
});

test("Instagram chat can inspect an attached JPEG and retains it while the user drafts", async () => {
  const page = await source("src/app/chat/[slug]/page.tsx");
  const chatRoute = await source("src/app/api/nexa/chat/route.ts");
  const model = await source("src/lib/agentBuilder/modelClients.ts");
  const store = await source("src/lib/connectorChatStore.ts");
  assert.match(page, /slug === "instagram"/);
  assert.match(page, /images:/);
  assert.match(page, /turnAttachments\.length/);
  assert.match(page, /stage-instagram/);
  assert.match(page, /latestInstagramCaption\(messages\)/);
  assert.match(page, /latestInstagramAltText\(messages\)/);
  assert.match(page, /draftedCaption:/);
  assert.ok(page.includes("application/pdf"));
  assert.ok(chatRoute.includes("application/pdf"));
  assert.match(page, /setAttachments\(\[\]\)/);
  assert.match(chatRoute, /Photo understanding is temporarily unavailable/);
  assert.match(chatRoute, /images: imageInputs/);
  assert.match(chatRoute, /Instagram-specific rules/);
  assert.match(model, /inlineData: \{ mimeType: image\.mimeType, data: image\.data \}/);
  assert.match(store, /Filenames only — never store file bytes/);
});

test("Instagram photo publishing is a two-step, approval-gated container workflow", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  const planRoute = await source("src/app/api/nexa/plan/route.ts");
  const executor = await source("src/app/api/nexa/execute-step/route.ts");
  const tasks = await source("src/lib/nexa/taskStore.ts");
  assert.match(planner, /preferredToolkit\?/);
  assert.match(planner, /INSTAGRAM_POST_IG_USER_MEDIA"/);
  assert.match(planner, /INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH/);
  assert.match(planner, /INSTAGRAM_POST_IG_MEDIA_COMMENTS/);
  assert.match(planner, /INSTAGRAM_POST_IG_COMMENT_REPLIES/);
  assert.match(planner, /INSTAGRAM_SEND_TEXT_MESSAGE/);
  assert.match(planner, /numeric Instagram-scoped ID/);
  assert.match(planner, /TextEncoder\(\)/);
  assert.match(planner, /Reels, Stories, and carousels are not enabled/);
  assert.match(planner, /commentHashtags\.length > 4/);
  assert.match(planner, /commentUrls\.length > 1/);
  assert.match(planner, /numeric Instagram media ID/);
  assert.match(planner, /image_file: params\.mediaAttachment/);
  assert.match(planner, /alt_text: params\.draftedAltText/);
  assert.match(planner, /__FROM_PREVIOUS_INSTAGRAM_CONTAINER__/);
  assert.match(planner, /requiresApproval: true/);
  assert.match(planner, /hashtags\.length > 30/);
  assert.match(planner, /slice\(0, 2200\)/);
  assert.match(planRoute, /verifyInstagramMediaToken\(mediaAttachmentToken, auth\.userId\)/);
  assert.match(planRoute, /draftedCaption:/);
  assert.match(planRoute, /draftedAltText:/);
  assert.match(executor, /getInstagramContainerIdFromPreviousStep/);
  assert.match(executor, /instagramConversationContainsRecipient/);
  assert.match(executor, /INSTAGRAM_LIST_ALL_CONVERSATIONS/);
  assert.match(executor, /conversation is not currently open for replies/);
  assert.match(tasks, /prepared\.status !== "completed"/);
  assert.match(tasks, /Prepare the Instagram photo successfully before approving publication/);
});

test("Instagram reads choose account media/profile/insights actions with current account arguments", async () => {
  const route = await source("src/app/api/nexa/read-app/route.ts");
  const resolver = await source("src/lib/nexa/resolveArgs.ts");
  const fallback = await source("src/lib/nexa/toolkitFallbacks.ts");
  assert.match(route, /GET_IG_USER_MEDIA/);
  assert.match(route, /args\.ig_user_id = "me"/);
  assert.match(route, /INSTAGRAM_LIST_ALL_CONVERSATIONS/);
  assert.match(route, /args\.fields = "id,media_type,media_url,permalink,caption,timestamp,like_count,comments_count"/);
  assert.match(route, /Instagram connections require a Business or Creator account/);
  assert.match(resolver, /toolkit === "instagram"/);
  assert.match(resolver, /INSTAGRAM_LIST_ALL_MESSAGES/);
  assert.match(resolver, /args\.period = str\(args\.period\) \|\| "day"/);
  assert.match(fallback, /INSTAGRAM_GET_IG_USER_MEDIA/);
});
