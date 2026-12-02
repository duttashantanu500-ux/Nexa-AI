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
  const isDisabled = Boolean(a.isDisabled ?? a.is_disabled);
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
  nexaUserId: string
): Promise<ComposioAccountView[]> {
  const userId = composioUserId(nexaUserId);
  if (!userId) return [];

  const res = await composioFetch(
    `/connected_accounts?user_ids=${encodeURIComponent(userId)}&limit=50`
  );
  if (!res.ok) {
    throw new Error("Could not verify connected accounts with the provider.");
  }
  const items =
    res.data?.items ||
    res.data?.data ||
    res.data?.connected_accounts ||
    (Array.isArray(res.data) ? res.data : []);
  if (!Array.isArray(items)) return [];
  return items.map(mapAccount);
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
  | { ok: false; message: string; used: number; limit: number }
> {
  let used = 0;
  try {
    used = await countActiveConnections(nexaUserId);
  } catch {
    return {
      ok: false,
      used: 0,
      limit: Number.isFinite(maxAllowed) ? maxAllowed : Number.POSITIVE_INFINITY,
      message: "Could not verify your connected accounts. Please retry before connecting another app.",
    };
  }
  const limit = Number.isFinite(maxAllowed) ? maxAllowed : Number.POSITIVE_INFINITY;
  if (Number.isFinite(limit) && used >= limit) {
    return {
      ok: false,
      used,
      limit,
      message: LIMIT_MESSAGES.connections,
    };
  }
  return { ok: true, used, limit };
}

export { MAX_COMPOSIO_CONNECTIONS, MAX_FREE_CONNECTIONS };
