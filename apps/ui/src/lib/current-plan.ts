import { isCurrentSubscription } from "@beztack/payments/subscription";
import type { TFunction } from "i18next";

/**
 * What the app says about the Current plan: its name, its status and the date that matters. Shared
 * by Home and Billing, so both describe one Subscription the same way.
 */

export type PlanStatus =
  | "adminOverride"
  | "free"
  /** A paid tier with no Subscription to describe. */
  | "noSubscription"
  | "active"
  | "trialing"
  /** In force, and set to end instead of renewing. */
  | "canceling"
  /** Canceled, but the paid period has not ended. */
  | "canceledWithAccess"
  | "canceled"
  | "past_due"
  | "paused"
  | "pending"
  | "inactive"
  /** The Payment provider sent a status this app does not know. */
  | "unknown";

export type PlanSubscription = {
  /** Wider than the Subscription type: Payment providers can send a status it does not list. */
  status: string;
  cancelAtPeriodEnd?: boolean;
  currentPeriodEnd?: Date | string | null;
};

const STATUS_BY_PROVIDER_STATUS: Record<string, PlanStatus | undefined> = {
  active: "active",
  trialing: "trialing",
  canceled: "canceled",
  past_due: "past_due",
  unpaid: "past_due",
  paused: "paused",
  pending: "pending",
  inactive: "inactive",
};

/** Subscriptions that are over: they say nothing about an account that is on the Free plan. */
const ENDED_STATUSES: readonly PlanStatus[] = ["canceled", "inactive"];

export function subscriptionStatusOf(
  subscription: PlanSubscription,
  now: Date = new Date(),
): PlanStatus {
  const isCurrent = isCurrentSubscription(subscription, now);
  if (subscription.cancelAtPeriodEnd && isCurrent) {
    return "canceling";
  }
  if (subscription.status === "canceled" && isCurrent) {
    return "canceledWithAccess";
  }
  return STATUS_BY_PROVIDER_STATUS[subscription.status] ?? "unknown";
}

export function planStatusOf(
  args: {
    isFree: boolean;
    hasAdminOverride: boolean;
    subscription: PlanSubscription | null;
  },
  now: Date = new Date(),
): PlanStatus {
  if (args.hasAdminOverride) {
    return "adminOverride";
  }
  if (args.subscription) {
    return subscriptionStatusOf(args.subscription, now);
  }
  return args.isFree ? "free" : "noSubscription";
}

/**
 * The Subscription that explains the Current plan: the Current Subscription, or else one that still
 * needs attention (an overdue payment, a pause). One that ended only explains a paid tier.
 */
export function subscriptionBehindPlan<T extends PlanSubscription>(
  subscriptions: readonly T[],
  isFree: boolean,
  now: Date = new Date(),
): T | null {
  const current = subscriptions.find((subscription) => isCurrentSubscription(subscription, now));
  const unresolved = subscriptions.find(
    (subscription) => !ENDED_STATUSES.includes(subscriptionStatusOf(subscription, now)),
  );
  return current ?? unresolved ?? (isFree ? null : (subscriptions.at(0) ?? null));
}

/** Key of the sentence about the end of the paid period: only a plan that renews says "renews". */
export function periodEndKeyOf(
  status: PlanStatus,
  periodEnd: Date | string,
  now: Date = new Date(),
): string {
  if (new Date(periodEnd).getTime() <= now.getTime()) {
    return "billing.plan.date.ended";
  }
  switch (status) {
    case "active":
      return "billing.plan.date.renews";
    case "trialing":
      return "billing.plan.date.trialEnds";
    case "canceling":
      return "billing.plan.date.endsOn";
    case "canceledWithAccess":
      return "billing.plan.date.accessUntil";
    default:
      return "billing.plan.date.periodEnds";
  }
}

/** The tier's name in the user's language; an unknown tier keeps the given fallback. */
export function tierName(t: TFunction, tierId: string, fallback?: string): string {
  return t(`membership.tiers.${tierId}`, {
    defaultValue: fallback ?? tierId.charAt(0).toUpperCase() + tierId.slice(1),
  });
}
