/**
 * Composio connected-account helpers (REST only).
 * Only *fully connected* accounts consume plan slots.
 * Pending / connecting / expired / failed do not.
 */

import {
  MAX_COMPOSIO_CONNECTIONS,
  MAX_FREE_CONNECTIONS,
  LIMIT_MESSAGES,
} from "@/lib/plans";
import { composioFetch, composioUserId } from "./client";

export type ConnectionLifecycle =
  | "disconnected"
  | "connecting"
  | "connected"
  | "authorization_pending"
  | "cancelled"
  | "failed"
  | "expired"
  | "reconnect_required";

export type ComposioAccountView = {
  id: string;
  toolkit: string;
  status: string;
  lifecycle: ConnectionLifecycle;
  createdAt?: string;
  isDisabled?: boolean;
};

/** Map raw provider status → Nexa lifecycle (never mark connected on INITIATED). */
export function toLifecycle(
  status: string,
  isDisabled?: boolean
): ConnectionLifecycle {
  if (isDisabled) return "reconnect_required";
  const s = String(status || "").toUpperCase();
  if (s === "ACTIVE" || s === "CONNECTED" || s === "ENABLED" || s === "SUCCESS") {
    return "connected";
  }
  if (
    s === "INITIATED" ||
    s === "INITIALIZING" ||
    s === "PENDING" ||
    s === "AUTHORIZING"
  ) {
    return "connecting";
  }
  if (s === "EXPIRED") return "expired";
  if (s === "FAILED" || s === "ERROR") return "failed";
  if (s === "CANCELLED" || s === "CANCELED") return "cancelled";
  if (s === "INACTIVE" || s === "REVOKED") return "reconnect_required";
  return "authorization_pending";
}

/** True only when the user finished sign-in and the account is usable. */
export function isFullyConnected(
  status: string,
  isDisabled?: boolean
): boolean {
  return toLifecycle(status, isDisabled) === "connected";
}

function mapAccount(a: any): ComposioAccountView {
  const status = String(a.status || "UNKNOWN");
  const isDisabled = Boolean(
    a.isDisabled ?? a.is_disabled ?? a.auth_config?.is_disabled ?? a.auth_config?.isDisabled
  );
  return {
    id: String(a.id || a.nanoid || ""),
    toolkit: String(
      a.toolkit?.slug ||
        a.appName ||
        a.appUniqueId ||
        a.toolkit_slug ||
        a.app_name ||
        "unknown"
    ).toLowerCase(),
    status,
    lifecycle: toLifecycle(status, isDisabled),
    createdAt: a.createdAt || a.created_at,
    isDisabled,
  };
}

export async function listUserAccounts(
  nexaUserId: string,
  timeoutMs = 12_000
): Promise<ComposioAccountView[]> {
  const userId = composioUserId(nexaUserId);
  if (!userId) return [];

  // Composio's connected-account list is cursor-paginated. Fetch every page
  // so both slot enforcement and execution account selection see the same set.
  const pageSize = 50;
  const maxPages = 100;
  const seenCursors = new Set<string>();
  const allItems: any[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams({
      user_ids: userId,
      limit: String(pageSize),
    });
    if (cursor) params.set("cursor", cursor);

    const res = await composioFetch(`/connected_accounts?${params.toString()}`, undefined, timeoutMs);
    if (!res.ok) {
      throw new Error("Could not verify connected accounts with the provider.");
    }

    const items =
      res.data?.items ??
      res.data?.data ??
      res.data?.connected_accounts ??
      (Array.isArray(res.data) ? res.data : null);
    if (!Array.isArray(items)) {
      throw new Error("The connected-account response was incomplete.");
    }
    allItems.push(...items);

    const rawNextCursor = res.data?.next_cursor ?? res.data?.nextCursor;
    if (
      rawNextCursor !== undefined &&
      rawNextCursor !== null &&
      typeof rawNextCursor !== "string"
    ) {
      throw new Error("The connected-account pagination metadata was invalid.");
    }
    const nextCursor =
      typeof rawNextCursor === "string" && rawNextCursor.trim()
        ? rawNextCursor.trim()
        : null;

    const totalPages = Number(res.data?.total_pages ?? res.data?.totalPages);
    const currentPage = Number(res.data?.current_page ?? res.data?.currentPage);
    const providerReportsMorePages =
      Number.isFinite(totalPages) &&
      Number.isFinite(currentPage) &&
      totalPages > 0 &&
      currentPage > 0 &&
      totalPages > currentPage;

    // Never silently accept a truncated page when the provider says more
    // pages exist but omitted the cursor required to retrieve them.
    if (!nextCursor) {
      if (providerReportsMorePages) {
        throw new Error("The connected-account listing ended before all pages were read.");
      }
      return allItems.map(mapAccount);
    }

    // A repeated cursor or an unexpectedly long listing must fail closed.
    // Returning a partial list here could undercount a user's plan usage.
    if (seenCursors.has(nextCursor)) {
      throw new Error("The connected-account pagination cursor repeated.");
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  throw new Error("Connected-account listing exceeded the safe pagination limit.");
}

export async function countActiveConnections(
  nexaUserId: string
): Promise<number> {
  const accounts = await listUserAccounts(nexaUserId);
  // One slot per connected account, not per toolkit. Multiple accounts
  // for the same app (for example, two Gmail accounts) consume two slots.
  // De-duplicate repeated provider rows by connected-account ID.
  const connected = accounts.filter((a) =>
    isFullyConnected(a.status, a.isDisabled)
  );
  const uniqueAccounts = new Set(
    connected.map((account, index) =>
      account.id ? `id:${account.id}` : `row:${index}`
    )
  );
  return uniqueAccounts.size;
}

/**
 * @param maxAllowed — from plan (5 free, Infinity pro). Defaults to free max.
 */
export async function assertCanAddConnection(
  nexaUserId: string,
  maxAllowed: number = MAX_FREE_CONNECTIONS
): Promise<
  | { ok: true; used: number; limit: number }
  | { ok: false; reason: "limit" | "unavailable"; message: string; used: number; limit: number }
> {
  let used = 0;
  try {
    used = await countActiveConnections(nexaUserId);
  } catch {
    const limit = Number.isFinite(maxAllowed) ? maxAllowed : Number.POSITIVE_INFINITY;
    return {
      ok: false,
      reason: "unavailable",
      used: 0,
      limit,
      message: "Could not verify your connected accounts. Please retry before connecting another app.",
    };
  }
  const limit = Number.isFinite(maxAllowed) ? maxAllowed : Number.POSITIVE_INFINITY;
  if (Number.isFinite(limit) && used >= limit) {
    return {
      ok: false,
      reason: "limit",
      used,
      limit,
      message: LIMIT_MESSAGES.connections,
    };
  }
  return { ok: true, used, limit };
}

export { MAX_COMPOSIO_CONNECTIONS, MAX_FREE_CONNECTIONS };
