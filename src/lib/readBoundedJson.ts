export type BoundedJsonResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; status: 400 | 413; message: string };

/** Read a JSON object with both declared and streamed byte limits. */
export async function readBoundedJsonObject(
  request: Request,
  maxBytes = 32 * 1024
): Promise<BoundedJsonResult> {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { ok: false, status: 413, message: "That request is too large." };
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, status: 400, message: "The request could not be read." };
  }
  if (new TextEncoder().encode(raw).byteLength > maxBytes) {
    return { ok: false, status: 413, message: "That request is too large." };
  }

  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, status: 400, message: "Invalid request." };
    }
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, message: "Invalid request." };
  }
}

/** Keep only bounded string fields from a user-supplied input object. */
export function asBoundedStringRecord(
  value: unknown,
  maxEntries = 50,
  maxValueLength = 8_000
): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .slice(0, maxEntries)
      .filter(([key, item]) => key.length > 0 && typeof item === "string")
      .map(([key, item]) => [key.slice(0, 100), (item as string).slice(0, maxValueLength)])
  );
}
