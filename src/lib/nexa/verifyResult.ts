/**
 * Verification engine — never mark a step Completed without evidence.
 * Summaries are user-facing: never include tool slugs or internal names.
 */

export type VerifyOutcome = {
  verified: boolean;
  status: "completed" | "partial" | "failed";
  summary: string;
};

function isEmptyPayload(data: unknown): boolean {
  if (data == null) return true;
  if (typeof data === "string") return data.trim().length === 0;
  if (Array.isArray(data)) return data.length === 0;
  if (typeof data === "object") {
    const o = data as Record<string, unknown>;
    if (o.error || o.successful === false) return false;
    const keys = Object.keys(o);
    if (!keys.length) return true;
    for (const k of [
      "items",
      "data",
      "messages",
      "emails",
      "channels",
      "results",
      "threads",
    ]) {
      if (Array.isArray(o[k]) && (o[k] as unknown[]).length === 0) return true;
    }
  }
  return false;
}

function hasErrorSignal(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const o = data as Record<string, unknown>;
  if (o.successful === false) {
    return String(o.error || o.message || "That action did not complete.");
  }
  if (o.error) {
    if (typeof o.error === "string") return o.error;
    if (typeof o.error === "object" && o.error) {
      const e = o.error as Record<string, unknown>;
      return String(e.message || e.error || "That action failed.");
    }
  }
  return null;
}

function humanizeError(raw: string): string {
  let t = String(raw || "");
  t = t.replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, "this action");
  t = t.replace(/\b\w+_read_action\b/gi, "this read");
  t = t.replace(/\b\w+_write_action\b/gi, "this write");
  t = t.replace(/\bComposio\b/gi, "");
  t = t.replace(/\btool[_\s-]?slug\b/gi, "action");
  t = t.replace(/[ \t]{2,}/g, " ").trim();
  return t || "That action failed. Try again or reconnect the app.";
}

export function verifyToolResult(params: {
  transportOk: boolean;
  transportError?: string;
  data?: unknown;
  toolSlug?: string;
}): VerifyOutcome {
  if (!params.transportOk) {
    return {
      verified: false,
      status: "failed",
      summary: humanizeError(
        params.transportError || "Could not reach the connected app."
      ),
    };
  }

  const err = hasErrorSignal(params.data);
  if (err) {
    return {
      verified: false,
      status: "failed",
      summary: humanizeError(err),
    };
  }

  if (isEmptyPayload(params.data)) {
    return {
      verified: true,
      status: "partial",
      summary: "Connected successfully, but nothing matched that request.",
    };
  }

  return {
    verified: true,
    status: "completed",
    summary: "Got results from the connected app.",
  };
}
