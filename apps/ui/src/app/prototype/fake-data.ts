// PROTOTYPE (BZ-180), throwaway: fake data for /prototype. No API calls.

import { DEMO_TEST_CARDS, PROVIDER_LABELS } from "../auth/demo-test-cards";

export const APP_NAME = "Beztack";

export type PlanId = "free" | "pro" | "business";

export type FakePlan = {
  id: PlanId;
  /** Minor units (centésimos), per month. Yearly is ten months. */
  monthly: number;
  members: number;
  storageGb: number;
  aiCalls: number;
  prioritySupport: boolean;
};

export const CURRENCY = "UYU";

export const PLANS: FakePlan[] = [
  { id: "free", monthly: 0, members: 2, storageGb: 1, aiCalls: 100, prioritySupport: false },
  { id: "pro", monthly: 79_000, members: 10, storageGb: 10, aiCalls: 1000, prioritySupport: false },
  {
    id: "business",
    monthly: 199_000,
    members: 50,
    storageGb: 100,
    aiCalls: 10_000,
    prioritySupport: true,
  },
];

export const CURRENT_PLAN_ID: PlanId = "pro";
export const RECOMMENDED_PLAN_ID: PlanId = "business";
export const RENEWS_ON = "2027-01-17";

export const USAGE = [
  { id: "members", used: 4, limit: 10 },
  { id: "storage", used: 2.1, limit: 10 },
  { id: "aiCalls", used: 340, limit: 1000 },
] as const;

export const INVOICES = [
  { id: "inv-0012", date: "2026-12-17", amount: 79_000 },
  { id: "inv-0011", date: "2026-11-17", amount: 79_000 },
  { id: "inv-0010", date: "2026-10-17", amount: 52_667 },
];

/** The real Mercado Pago sandbox cards the demo panel shows. */
export const TEST_CARDS = DEMO_TEST_CARDS.mercadopago;
export const TEST_CARDS_PROVIDER = PROVIDER_LABELS.mercadopago;

export const yearly = (monthly: number) => monthly * 10;
