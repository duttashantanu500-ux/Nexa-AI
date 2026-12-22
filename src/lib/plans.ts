/**
 * Nexa plan definitions — Free + Pro only.
 * Source of truth for limits and feature flags.
 */

export type PlanId = "free" | "pro";

export type SubscriptionStatus =
  | "free"
  | "active"
  | "canceling"
  | "past_due"
  | "on_hold"
  | "expired"
  | "failed";

export interface PlanLimits {
  maxAgents: number;
  maxConnections: number;
  maxRunsPerMonth: number;
  /** User + assistant messages counted per calendar month (UTC). */
  maxChatMessagesPerMonth: number;
  vaultBytes: number;
  advancedWorkflow: boolean;
  priorityExecution: boolean;
}

export interface PlanDefinition {
  id: PlanId;
  name: string;
  priceMonthlyCents: number;
  priceLabel: string;
  limits: PlanLimits;
  features: string[];
}

/** Free-plan connection slots (fully connected accounts only). */
export const MAX_FREE_CONNECTIONS = 5;

/** @deprecated prefer plan-aware limits from getPlanLimitsForUser */
export const MAX_COMPOSIO_CONNECTIONS = MAX_FREE_CONNECTIONS;

/**
 * QA / owner accounts that may connect the full launch catalogue (100 apps).
 * Does not change public Free plan for other users.
 */
export const UNLIMITED_CONNECTION_USER_IDS = new Set<string>([
  "d2f7e109-5eb1-469e-9af5-9937bcbb192d", // g97018837@gmail.com — Nexa test account
]);

export function hasUnlimitedConnections(
  userId: string | null | undefined
): boolean {
  if (!userId) return false;
  return UNLIMITED_CONNECTION_USER_IDS.has(String(userId));
}

export const PLAN_FREE: PlanDefinition = {
  id: "free",
  name: "Free",
  priceMonthlyCents: 0,
  priceLabel: "$0/month",
  limits: {
    maxAgents: 3,
    maxConnections: MAX_FREE_CONNECTIONS,
    maxRunsPerMonth: 100,
    maxChatMessagesPerMonth: 5_000,
    vaultBytes: 500 * 1024 * 1024,
    advancedWorkflow: false,
    priorityExecution: false,
  },
  features: [
    "Up to 3 AI employees",
    "Up to 5 app connections",
    "100 work runs per month",
    "5,000 chat messages per month",
    "500 MB Vault storage",
    "Scheduling",
    "AI Employee Builder",
    "Work history",
  ],
};

export const PLAN_PRO: PlanDefinition = {
  id: "pro",
  name: "Pro",
  priceMonthlyCents: 900,
  priceLabel: "$9/month",
  limits: {
    maxAgents: 20,
    maxConnections: Number.POSITIVE_INFINITY,
    maxRunsPerMonth: 1_000,
    maxChatMessagesPerMonth: 200_000,
    vaultBytes: 5 * 1024 * 1024 * 1024,
    advancedWorkflow: true,
    priorityExecution: true,
  },
  features: [
    "Up to 20 AI employees",
    "Unlimited app connection slots",
    "1,000 work runs per month",
    "200,000 chat messages per month",
    "5 GB Vault storage",
    "Scheduling",
    "AI Employee Builder",
    "Work history",
    "Advanced workflow options",
    "Priority execution",
  ],
};

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: PLAN_FREE,
  pro: PLAN_PRO,
};

export function getPlan(id: PlanId | string | null | undefined): PlanDefinition {
  if (id === "pro") return PLAN_PRO;
  return PLAN_FREE;
}

export function hasProAccess(status: SubscriptionStatus | string | null | undefined): boolean {
  return status === "active" || status === "canceling" || status === "past_due";
}

export function effectivePlanId(
  status: SubscriptionStatus | string | null | undefined
): PlanId {
  return hasProAccess(status) ? "pro" : "free";
}

/** Plan limits with QA overrides (e.g. unlimited connections for test account). */
export function getPlanLimitsForUser(
  userId: string | null | undefined,
  status: SubscriptionStatus | string | null | undefined
): PlanLimits {
  const base = getPlan(effectivePlanId(status)).limits;
  if (hasUnlimitedConnections(userId)) {
    return { ...base, maxConnections: Number.POSITIVE_INFINITY };
  }
  return base;
}

export function formatBytesLimit(bytes: number): string {
  if (!Number.isFinite(bytes)) return "Unlimited";
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(0)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  }
  return `${bytes} B`;
}

export function formatConnectionLimit(n: number): string {
  if (!Number.isFinite(n)) return "Unlimited";
  return String(n);
}

export const LIMIT_MESSAGES = {
  agents:
    "You’ve reached your AI employee limit. Upgrade to Pro for more seats.",
  connections:
    "You’ve used all connection slots on Free (5). Disconnect one or upgrade to Pro for unlimited connections.",
  runs: "You’ve used all work runs for this month. Upgrade to Pro for more.",
  chat: "You’ve used all chat messages for this month. Upgrade to Pro for a much higher limit.",
  vault: "Your Vault is full. Upgrade to Pro for more storage.",
  advancedWorkflow: "Advanced workflow options need Pro.",
  priorityExecution: "Priority execution needs Pro.",
} as const;

export type LimitKind = keyof typeof LIMIT_MESSAGES;
