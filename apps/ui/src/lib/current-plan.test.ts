import { describe, expect, it } from "vitest";
import {
  periodEndKeyOf,
  planStatusOf,
  type PlanSubscription,
  subscriptionBehindPlan,
  subscriptionStatusOf,
} from "./current-plan";
import en from "./i18n/locales/en.json";
import es from "./i18n/locales/es.json";

const NOW = new Date("2026-11-10T12:00:00Z");
const FUTURE = "2026-12-01T12:00:00Z";
const PAST = "2026-10-20T12:00:00Z";

function subscription(changes: Partial<PlanSubscription> = {}): PlanSubscription {
  return { status: "active", cancelAtPeriodEnd: false, currentPeriodEnd: FUTURE, ...changes };
}

describe("subscriptionStatusOf", () => {
  it.each([
    ["active", subscription(), "active"],
    ["trialing", subscription({ status: "trialing" }), "trialing"],
    ["set to cancel", subscription({ cancelAtPeriodEnd: true }), "canceling"],
    [
      "a trial set to cancel",
      subscription({ status: "trialing", cancelAtPeriodEnd: true }),
      "canceling",
    ],
    ["canceled with time left", subscription({ status: "canceled" }), "canceledWithAccess"],
    ["canceled", subscription({ status: "canceled", currentPeriodEnd: PAST }), "canceled"],
    [
      "canceled at the end of its period",
      subscription({ status: "canceled", currentPeriodEnd: PAST, cancelAtPeriodEnd: true }),
      "canceled",
    ],
    [
      "canceled, date unknown",
      subscription({ status: "canceled", currentPeriodEnd: null }),
      "canceled",
    ],
    ["past due", subscription({ status: "past_due" }), "past_due"],
    [
      "past due and set to cancel",
      subscription({ status: "past_due", cancelAtPeriodEnd: true }),
      "past_due",
    ],
    ["unpaid", subscription({ status: "unpaid" }), "past_due"],
    ["paused", subscription({ status: "paused" }), "paused"],
    ["pending", subscription({ status: "pending" }), "pending"],
    ["inactive", subscription({ status: "inactive" }), "inactive"],
    ["a status it does not know", subscription({ status: "on_hold" }), "unknown"],
  ])("reads %s", (_name, value, expected) => {
    expect(subscriptionStatusOf(value, NOW)).toBe(expected);
  });
});

describe("planStatusOf", () => {
  const plan = { isFree: false, hasAdminOverride: false, subscription: subscription() };

  it("puts an Admin tier override before the Subscription", () => {
    expect(planStatusOf({ ...plan, hasAdminOverride: true }, NOW)).toBe("adminOverride");
  });

  it("follows the Subscription when there is one, also on the Free tier", () => {
    const pastDue = subscription({ status: "past_due" });
    expect(planStatusOf(plan, NOW)).toBe("active");
    expect(planStatusOf({ ...plan, isFree: true, subscription: pastDue }, NOW)).toBe("past_due");
  });

  it("tells the Free plan from a paid tier with no Subscription", () => {
    expect(planStatusOf({ ...plan, isFree: true, subscription: null }, NOW)).toBe("free");
    expect(planStatusOf({ ...plan, subscription: null }, NOW)).toBe("noSubscription");
  });
});

describe("subscriptionBehindPlan", () => {
  const ended = subscription({ status: "canceled", currentPeriodEnd: PAST });
  const overdue = subscription({ status: "past_due" });
  const current = subscription();

  it("prefers the Current Subscription, then one that needs attention", () => {
    expect(subscriptionBehindPlan([ended, overdue, current], false, NOW)).toBe(current);
    expect(subscriptionBehindPlan([ended, overdue], true, NOW)).toBe(overdue);
  });

  it("uses an ended Subscription for a paid tier, never for the Free plan", () => {
    expect(subscriptionBehindPlan([ended], false, NOW)).toBe(ended);
    expect(subscriptionBehindPlan([ended], true, NOW)).toBeNull();
  });

  // A first payment that failed stays "pending" forever with some Payment providers.
  it.each(["pending", "paused", "on_hold"])(
    "lets a %s Subscription describe a paid tier, never the Free plan",
    (status) => {
      const waiting = subscription({ status });
      expect(subscriptionBehindPlan([ended, waiting], false, NOW)).toBe(waiting);
      expect(subscriptionBehindPlan([waiting], true, NOW)).toBeNull();
    },
  );
});

describe("periodEndKeyOf", () => {
  it.each([
    ["active", "renews"],
    ["trialing", "trialEnds"],
    ["canceling", "endsOn"],
    ["canceledWithAccess", "accessUntil"],
    ["past_due", "periodEnds"],
  ] as const)("%s uses %s", (status, key) => {
    expect(periodEndKeyOf(status, FUTURE, { now: NOW })).toBe(`billing.plan.date.${key}`);
  });

  it.each(["pending", "paused"] as const)("gives no date to a %s Subscription", (status) => {
    expect(periodEndKeyOf(status, FUTURE, { now: NOW })).toBeNull();
    expect(periodEndKeyOf(status, PAST, { now: NOW })).toBeNull();
  });

  it("says the plan lasts until the date when another one starts then", () => {
    const options = { now: NOW, changesPlan: true };
    expect(periodEndKeyOf("active", FUTURE, options)).toBe("billing.plan.date.planUntil");
    expect(periodEndKeyOf("trialing", FUTURE, options)).toBe("billing.plan.date.planUntil");
    expect(periodEndKeyOf("canceling", FUTURE, options)).toBe("billing.plan.date.endsOn");
    expect(periodEndKeyOf("active", PAST, options)).toBe("billing.plan.date.ended");
  });

  it("never announces a renewal that already passed", () => {
    expect(periodEndKeyOf("active", PAST, { now: NOW })).toBe("billing.plan.date.ended");
  });
});

describe.each([
  ["en", en],
  ["es", es],
])("plan status texts in %s", (_language, locale) => {
  it("differ from one another", () => {
    const texts = Object.values(locale.billing.plan.status);
    expect(new Set(texts).size).toBe(texts.length);
  });
});
