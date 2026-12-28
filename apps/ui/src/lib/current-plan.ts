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

/** Subscriptions that are over: they explain a paid tier only when nothing else does. */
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
 * needs attention. The Free plan is explained only by an overdue payment, which can be what caused
 * it. A first payment that failed can stay `pending` forever, and a paused Subscription is not what
 * the account is using.
 */
export function subscriptionBehindPlan<T extends PlanSubscription>(
  subscriptions: readonly T[],
  isFree: boolean,
  now: Date = new Date(),
): T | null {
  const current = subscriptions.find((subscription) => isCurrentSubscription(subscription, now));
  if (current) {
    return current;
  }
  const statusOf = (subscription: T) => subscriptionStatusOf(subscription, now);
  if (isFree) {
    return subscriptions.find((subscription) => statusOf(subscription) === "past_due") ?? null;
  }
  return (
    subscriptions.find((subscription) => !ENDED_STATUSES.includes(statusOf(subscription))) ??
    subscriptions.at(0) ??
    null
  );
}

type PeriodEndOptions = {
  now?: Date;
  /** A Pending Plan change starts another plan on that date. */
  changesPlan?: boolean;
};

/**
 * Key of the sentence about the end of the paid period: only a plan that renews as it is says
 * "renews". `null` when no period is running: a Subscription that never started, or is paused.
 */
export function periodEndKeyOf(
  status: PlanStatus,
  periodEnd: Date | string,
  { now = new Date(), changesPlan = false }: PeriodEndOptions = {},
): string | null {
  if (status === "pending" || status === "paused") {
    return null;
  }
  if (new Date(periodEnd).getTime() <= now.getTime()) {
    return "billing.plan.date.ended";
  }
  if (changesPlan && (status === "active" || status === "trialing")) {
    return "billing.plan.date.planUntil";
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
