import { Check, CircleCheck, Clock, CreditCard, Home } from "lucide-react";
import type { TFunction } from "i18next";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { MembershipBadge } from "@/components/payments/membership-badge";
import { PlanPeriodEnd } from "@/components/payments/plan-status";
import { Button } from "@/components/ui/button";
import { type MembershipContextValue, useMembership } from "@/contexts/membership-context";
import { authClient } from "@/lib/auth-client";
import { subscriptionStatusOf, tierName } from "@/lib/current-plan";
import { formatLimit, formatNumber } from "@/lib/format";
import type { MembershipTierConfig } from "@/types/membership";
import { CheckoutResult, PlanSummary, PlanSummarySkeleton } from "./checkout-result";

const UNLIMITED = -1;

const formatLimitValue = (key: string, value: number, t: TFunction): string => {
  if (value === UNLIMITED) {
    return t("pricing.unlimited");
  }

  if (key === "apiCalls") {
    return t("billing.checkoutSuccess.perMonth", { value: formatNumber(value) });
  }

  return formatLimit(key, value);
};

function SectionTitle({ children }: { children: string }) {
  return <h2 className="font-semibold">{children}</h2>;
}

/** Features and limits of the plan, split by a hairline where they fit side by side. */
function PlanContents({ tierConfig }: { tierConfig: MembershipTierConfig }) {
  const { t } = useTranslation();
  const limits = Object.entries(tierConfig.limits ?? {});

  return (
    <div className="grid gap-8 text-sm sm:auto-cols-fr sm:grid-flow-col sm:gap-0 sm:divide-x sm:*:not-first:pl-6 sm:*:not-last:pr-6">
      {tierConfig.features.length > 0 && (
        <section className="space-y-3">
          <SectionTitle>{t("billing.checkoutSuccess.included")}</SectionTitle>
          <ul className="space-y-2 text-muted-foreground">
            {tierConfig.features.map((feature) => (
              <li className="flex items-start gap-2" key={feature}>
                <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-foreground" />
                <span>{t(`pricing.features.${feature}`, { defaultValue: humanize(feature) })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {limits.length > 0 && (
        <section className="space-y-3">
          <SectionTitle>{t("billing.checkoutSuccess.usageLimits")}</SectionTitle>
          <dl className="divide-y">
            {limits.map(([key, value]) => (
              <div className="flex justify-between gap-4 py-2 first:pt-0" key={key}>
                <dt className="text-muted-foreground">
                  {t(`pricing.limits.${key}`, { defaultValue: humanize(key) })}
                </dt>
                <dd className="font-medium tabular-nums">{formatLimitValue(key, value, t)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}

/** "email_support" or "apiCalls" as words, for a catalog key with no translation. */
function humanize(key: string): string {
  const words = key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function NextSteps() {
  const { t } = useTranslation();
  return (
    <section className="space-y-3 text-sm">
      <SectionTitle>{t("billing.checkoutSuccess.whatsNext")}</SectionTitle>
      <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
        <li>{t("billing.checkoutSuccess.nextExplore")}</li>
        <li>{t("billing.checkoutSuccess.nextTeam")}</li>
        <li>{t("billing.checkoutSuccess.nextApi")}</li>
        <li>{t("billing.checkoutSuccess.nextSecurity")}</li>
      </ul>
    </section>
  );
}

type TransactionProps = { sessionId: string; organizationId: string | null };

/** For support: what the Payment provider calls this checkout. */
function Transaction({ sessionId, organizationId }: TransactionProps) {
  const { t } = useTranslation();
  return (
    <section className="space-y-3 text-sm">
      <SectionTitle>{t("billing.checkoutSuccess.transactionDetails")}</SectionTitle>
      <dl className="space-y-2">
        <div>
          <dt className="text-muted-foreground">{t("billing.checkoutSuccess.sessionId")}</dt>
          <dd className="wrap-anywhere">{sessionId}</dd>
        </div>
        {organizationId && (
          <div>
            <dt className="text-muted-foreground">{t("billing.checkoutSuccess.organization")}</dt>
            <dd className="wrap-anywhere">{organizationId}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}

type CheckoutSuccessViewProps = Pick<
  MembershipContextValue,
  | "currentTier"
  | "tierConfig"
  | "billingCadence"
  | "adminTierOverride"
  | "activeSubscription"
  | "isTierUnknown"
> & {
  /** The Membership or the products are still loading. */
  isLoading: boolean;
  sessionId: string | null;
  organizationId: string | null;
  onGoHome: () => void;
  onGoToBilling: () => void;
};

export function CheckoutSuccessView({
  currentTier,
  tierConfig,
  billingCadence,
  adminTierOverride,
  activeSubscription,
  isTierUnknown,
  isLoading,
  sessionId,
  organizationId,
  onGoHome,
  onGoToBilling,
}: CheckoutSuccessViewProps) {
  const { t } = useTranslation();

  if (isLoading) {
    return (
      <CheckoutResult icon={Clock} title={t("billing.checkoutSuccess.loading")}>
        <PlanSummarySkeleton />
      </CheckoutResult>
    );
  }

  const actions = (
    <>
      <Button onClick={onGoHome} size="lg">
        <Home aria-hidden="true" />
        {t("billing.checkoutSuccess.goToDashboard")}
      </Button>
      <Button onClick={onGoToBilling} size="lg" variant="outline">
        <CreditCard aria-hidden="true" />
        {t("billing.checkoutSuccess.manageBilling")}
      </Button>
    </>
  );
  const transaction = sessionId ? (
    <Transaction organizationId={organizationId} sessionId={sessionId} />
  ) : null;

  // The Payment provider can take a while to report the payment: until then nothing says that a
  // plan is active.
  if (isTierUnknown || currentTier === "free") {
    return (
      <CheckoutResult
        actions={actions}
        description={t("billing.checkoutSuccess.unconfirmedDescription")}
        icon={Clock}
        title={t("billing.checkoutSuccess.unconfirmedTitle")}
      >
        {transaction}
      </CheckoutResult>
    );
  }

  const name = tierName(t, currentTier, tierConfig?.name);
  // An Admin tier override is not paid for, so its tier's price is not what anyone pays.
  const amount =
    tierConfig && billingCadence && !adminTierOverride ? tierConfig.price[billingCadence] : 0;

  return (
    <CheckoutResult
      actions={actions}
      description={t("billing.checkoutSuccess.welcome", { plan: name })}
      icon={CircleCheck}
      title={t("billing.checkoutSuccess.title")}
    >
      <PlanSummary
        badge={<MembershipBadge tier={currentTier} />}
        label={t("billing.checkoutSuccess.plan")}
        name={name}
        note={
          activeSubscription && !adminTierOverride ? (
            <PlanPeriodEnd
              status={subscriptionStatusOf(activeSubscription)}
              subscription={activeSubscription}
            />
          ) : null
        }
        price={
          billingCadence && amount > 0
            ? {
                amount,
                currency: tierConfig?.currency,
                cadence: `/ ${t(`billing.cadenceUnit.${billingCadence}`)}`,
              }
            : null
        }
      />
      {tierConfig && <PlanContents tierConfig={tierConfig} />}
      <NextSteps />
      {transaction}
    </CheckoutResult>
  );
}

/** `/checkout-success`: where a Payment provider returns after a checkout. */
export default function CheckoutSuccess() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { refreshMembership, isLoading, ...membership } = useMembership();
  // The Membership is only asked for once the session is known.
  const { isPending: isSessionPending } = authClient.useSession();

  // Refresh membership data when component mounts
  useEffect(() => {
    refreshMembership().catch((error: unknown) => String(error));
  }, [refreshMembership]);

  return (
    <main>
      <CheckoutSuccessView
        activeSubscription={membership.activeSubscription}
        adminTierOverride={membership.adminTierOverride}
        billingCadence={membership.billingCadence}
        currentTier={membership.currentTier}
        isLoading={isLoading || isSessionPending}
        isTierUnknown={membership.isTierUnknown}
        onGoHome={() => navigate("/")}
        onGoToBilling={() => navigate("/billing")}
        organizationId={searchParams.get("organization_id")}
        sessionId={searchParams.get("session_id")}
        tierConfig={membership.tierConfig}
      />
    </main>
  );
}
