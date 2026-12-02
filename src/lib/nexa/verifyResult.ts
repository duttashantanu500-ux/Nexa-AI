/**
 * Verification engine — never mark a step Completed without evidence.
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
    if (o.error || o.successful === false) return false; // has explicit failure signal
    const keys = Object.keys(o);
    if (!keys.length) return true;
    // Treat an envelope as empty only when every recognized result collection
    // is empty. One empty auxiliary collection must not hide populated results.
    const collections = ["items", "data", "messages", "emails", "channels", "results"]
      .filter((k) => Array.isArray(o[k]));
    if (collections.length > 0 && collections.every((k) => (o[k] as unknown[]).length === 0)) {
      return true;
    }
  }
  return false;
}

function hasErrorSignal(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const o = data as Record<string, unknown>;
  if (o.successful === false) {
    return String(o.error || o.message || "Tool reported unsuccessful");
  }
  if (o.error) {
    if (typeof o.error === "string") return o.error;
    if (typeof o.error === "object" && o.error) {
      const e = o.error as Record<string, unknown>;
      return String(e.message || e.error || "Tool error");
    }
  }
  return null;
}

/**
 * Verify a tool execution response.
 * ok=false from transport → failed.
 * ok=true but error payload → failed.
 * ok=true empty list → partial (ran, nothing found).
 * ok=true with data → completed.
 */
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
      summary: params.transportError || "Tool call failed",
    };
  }

  const err = hasErrorSignal(params.data);
  if (err) {
    return {
      verified: false,
      status: "failed",
      summary: err.replace(/\bComposio\b/gi, "").trim(),
    };
  }

  if (isEmptyPayload(params.data)) {
    return {
      verified: true,
      status: "partial",
      summary: "Ran successfully but returned no items.",
    };
  }

  return {
    verified: true,
    status: "completed",
    summary: params.toolSlug
      ? `Verified result from ${params.toolSlug}.`
      : "Verified tool result.",
  };
}
