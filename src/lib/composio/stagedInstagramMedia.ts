import { createHmac, timingSafeEqual } from "node:crypto";
import { composioApiKey } from "@/lib/composio/client";

export type StagedInstagramMedia = {
  name: string;
  mimetype: "image/jpeg";
  s3key: string;
};

type SignedPayload = {
  version: 1;
  userId: string;
  expiresAt: number;
  toolkit: "instagram";
  file: StagedInstagramMedia;
};

export function signInstagramMedia(userId: string, file: StagedInstagramMedia): string {
  const key = composioApiKey();
  if (!key || !userId || !file.s3key) throw new Error("Media staging is unavailable.");
  const payload: SignedPayload = {
    version: 1,
    userId,
    expiresAt: Date.now() + 30 * 60 * 1000,
    toolkit: "instagram",
    file,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", key).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

export function verifyInstagramMediaToken(
  token: unknown,
  userId: string
): StagedInstagramMedia | null {
  if (typeof token !== "string" || token.length > 4096 || !userId) return null;
  const [encoded, supplied, extra] = token.split(".");
  if (!encoded || !supplied || extra) return null;
  const key = composioApiKey();
  if (!key) return null;
  const expected = createHmac("sha256", key).update(encoded).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(supplied, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SignedPayload;
    if (
      payload.version !== 1 ||
      payload.userId !== userId ||
      payload.toolkit !== "instagram" ||
      !Number.isFinite(payload.expiresAt) ||
      payload.expiresAt < Date.now() ||
      !payload.file ||
      payload.file.mimetype !== "image/jpeg" ||
      typeof payload.file.name !== "string" ||
      typeof payload.file.s3key !== "string" ||
      !payload.file.s3key ||
      payload.file.s3key.length > 2048
    ) return null;
    return payload.file;
  } catch {
    return null;
  }
}
