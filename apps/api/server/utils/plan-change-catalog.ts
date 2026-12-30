import { db, plan as planTable } from "@beztack/db";
import type { PaymentProviderAdapter } from "@beztack/payments";
import { and, eq } from "drizzle-orm";
import {
  classifyBillingCadence,
  type PlanChangeCatalogPlan,
  type PlanChangeStore,
} from "./plan-change";
import { checkoutBlocker } from "./plan-sale";

type PlanRow = typeof planTable.$inferSelect;

/** Null for a Billing cadence Beztack does not support. */
function toCatalogPlan(row: PlanRow): PlanChangeCatalogPlan | null {
  const billingCadence = classifyBillingCadence(row);
  if (!billingCadence) {
    return null;
  }

  return {
    id: row.id,
    paymentProvider: row.provider,
    providerPlanId: row.providerPlanId,
    canonicalTierId: row.canonicalTierId,
    tierRank: row.displayOrder ?? 0,
    billingCadence,
    price: { amount: row.price, currency: row.currency },
  };
}

/**
 * The Pricing catalog side of a Plan change store. `provider` is null for an
 * App admin, whose Admin tier override preview must work without the provider.
 */
export function createPlanChangeCatalog(
  provider: Pick<PaymentProviderAdapter, "listProducts" | "provider"> | null,
): Pick<PlanChangeStore, "listActiveVisiblePricingCatalogPlans" | "listPlanChangeCandidates"> {
  return {
    async listActiveVisiblePricingCatalogPlans(paymentProvider) {
      const rows = await db
        .select()
        .from(planTable)
        .where(
          and(
            eq(planTable.provider, paymentProvider),
            eq(planTable.visible, true),
            eq(planTable.status, "active"),
          ),
        );
      return rows.flatMap((row) => toCatalogPlan(row) ?? []);
    },
    async listPlanChangeCandidates(paymentProvider) {
      if (!provider) {
        return [];
      }
      const [rows, products] = await Promise.all([
        db.select().from(planTable).where(eq(planTable.provider, paymentProvider)),
        provider.listProducts(),
      ]);
      const productsById = new Map(products.map((product) => [product.id, product]));

      return rows.flatMap((row) => {
        const plan = toCatalogPlan(row);
        if (!plan) {
          return [];
        }
        const remoteProduct = productsById.get(row.providerPlanId ?? "") ?? null;
        const saleBlocker = checkoutBlocker({ localPlan: row, remoteProduct }, provider.provider);
        return [{ plan, saleBlocker }];
      });
    },
  };
}
