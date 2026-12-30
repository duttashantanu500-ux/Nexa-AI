import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { composioConfigured, composioFetch, composioUserId } from "@/lib/composio/client";
import { listUserAccounts, isFullyConnected } from "@/lib/composio/accounts";
import { getLaunchIntegration } from "@/lib/composio/launchIntegrations";
import { signInstagramMedia } from "@/lib/composio/stagedInstagramMedia";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_IMAGE_BYTES + 256 * 1024;

function safeFilename(value: string): string {
  const leaf = value.split(/[\\/]/).pop() || "instagram-photo.jpg";
  return leaf.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "instagram-photo.jpg";
}

/** Stage a user-owned JPEG in Composio's file store for Instagram to fetch. */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  if (!composioConfigured()) {
    return NextResponse.json({ ok: false, error: "Photo uploads are temporarily unavailable." }, { status: 503 });
  }

  try {
    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
      return NextResponse.json({ ok: false, error: "Choose a JPEG photo smaller than 4 MB." }, { status: 413 });
    }
    const accounts = await listUserAccounts(composioUserId(auth.userId));
    const instagramConnected = accounts.some(
      (account) =>
        isFullyConnected(account.status, account.isDisabled) &&
        getLaunchIntegration(String(account.toolkit || ""))?.slug === "instagram"
    );
    if (!instagramConnected) {
      return NextResponse.json(
        { ok: false, error: "Connect an Instagram Business or Creator account before attaching a photo." },
        { status: 403 }
      );
    }

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ ok: false, error: "The photo upload could not be read. Please attach it again." }, { status: 400 });
    }
    const candidate = form.get("file");
    if (!(candidate instanceof File)) {
      return NextResponse.json({ ok: false, error: "Choose a JPEG photo to attach." }, { status: 400 });
    }
    if (candidate.type !== "image/jpeg" || !/\.jpe?g$/i.test(candidate.name)) {
      return NextResponse.json({ ok: false, error: "Instagram photo posts need a JPEG image. Choose a .jpg or .jpeg file." }, { status: 415 });
    }
    if (candidate.size <= 0 || candidate.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ ok: false, error: "Choose a JPEG photo smaller than 4 MB." }, { status: 413 });
    }

    const bytes = Buffer.from(await candidate.arrayBuffer());
    if (bytes.length !== candidate.size) {
      return NextResponse.json({ ok: false, error: "The photo could not be read. Please attach it again." }, { status: 400 });
    }

    const filename = safeFilename(candidate.name);
    const md5 = createHash("md5").update(bytes).digest("hex");
    const requested = await composioFetch("/files/upload/request", {
      method: "POST",
      body: JSON.stringify({
        toolkit_slug: "instagram",
        tool_slug: "INSTAGRAM_POST_IG_USER_MEDIA",
        filename,
        mimetype: "image/jpeg",
        md5,
      }),
    });
    if (!requested.ok) {
      return NextResponse.json({ ok: false, error: "The photo could not be prepared for Instagram. Please try again." }, { status: 502 });
    }

    const uploadUrl = String(requested.data?.new_presigned_url || requested.data?.newPresignedUrl || "");
    const s3key = String(requested.data?.key || requested.data?.s3key || "");
    if (!uploadUrl.startsWith("https://") || !s3key) {
      return NextResponse.json({ ok: false, error: "Instagram photo storage returned an invalid upload reference." }, { status: 502 });
    }

    const uploaded = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: new Uint8Array(bytes),
      cache: "no-store",
    });
    if (!uploaded.ok) {
      return NextResponse.json({ ok: false, error: "The photo upload did not finish. Please attach it again." }, { status: 502 });
    }

    const file = { name: filename, mimetype: "image/jpeg" as const, s3key };
    const attachmentToken = signInstagramMedia(auth.userId, file);
    return NextResponse.json({
      ok: true,
      attachmentToken,
      name: filename,
      mimeType: "image/jpeg",
      size: candidate.size,
      expiresInSeconds: 1800,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "The photo could not be uploaded. Please try again." }, { status: 500 });
  }
}
