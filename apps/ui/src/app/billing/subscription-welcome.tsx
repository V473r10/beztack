import { CircleAlert, CircleCheck, Clock, Home, LogIn, Receipt, RefreshCw } from "lucide-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { PlanStatusBadge } from "@/components/payments/plan-status";
import { Button } from "@/components/ui/button";
import { type SubscriptionDetails, useSubscriptionDetails } from "@/hooks/use-subscription-details";
import { authClient } from "@/lib/auth-client";
import { periodEndKeyOf, subscriptionStatusOf } from "@/lib/current-plan";
import { formatDate } from "@/lib/format";
import { CheckoutResult, PlanSummary, PlanSummarySkeleton } from "./checkout-result";

const MONTHS_PER_YEAR = 12;
const DAYS_PER_WEEK = 7;

function frequencyLabel(
  frequency: number,
  frequencyType: NonNullable<SubscriptionDetails["price"]>["frequencyType"],
  t: TFunction,
): string {
  if (frequencyType === "months") {
    if (frequency === 1) {
      return t("billing.welcome.frequency.monthly");
    }
    if (frequency === MONTHS_PER_YEAR) {
      return t("billing.welcome.frequency.yearly");
    }
    return t("billing.welcome.frequency.everyMonths", { count: frequency });
  }
  if (frequency === 1) {
    return t("billing.welcome.frequency.daily");
  }
  if (frequency === DAYS_PER_WEEK) {
    return t("billing.welcome.frequency.weekly");
  }
  return t("billing.welcome.frequency.everyDays", { count: frequency });
}

type WelcomeError = { title: string; description: string };

function errorText(code: string, t: TFunction): WelcomeError {
  switch (code) {
    case "SUBSCRIPTION_NOT_FOUND":
      return {
        title: t("billing.welcome.errors.notFoundTitle"),
        description: t("billing.welcome.errors.notFoundDescription"),
      };
    case "SUBSCRIPTION_ACCESS_DENIED":
      return {
        title: t("billing.welcome.errors.accessDeniedTitle"),
        description: t("billing.welcome.errors.accessDeniedDescription"),
      };
    case "SUBSCRIPTION_ID_REQUIRED":
      return {
        title: t("billing.welcome.errors.idRequiredTitle"),
        description: t("billing.welcome.errors.idRequiredDescription"),
      };
    case "SUBSCRIPTION_FETCH_ERROR":
      return {
        title: t("billing.welcome.errors.fetchTitle"),
        description: t("billing.welcome.errors.fetchDescription"),
      };
    default:
      return {
        title: t("billing.welcome.errors.unexpectedTitle"),
        description: t("billing.welcome.errors.unexpectedDescription"),
      };
  }
}

type SubscriptionWelcomeViewProps = {
  /** The page has the id of a Subscription in its URL. */
  hasId: boolean;
  isLoading: boolean;
  error: Error | null;
  subscription: SubscriptionDetails | undefined;
  isSignedIn: boolean;
  userName?: string;
  onRetry: () => void;
  onGoHome: () => void;
  onGoToBilling: () => void;
  onSignIn: () => void;
};

export function SubscriptionWelcomeView({
  hasId,
  isLoading,
  error,
  subscription,
  isSignedIn,
  userName,
  onRetry,
  onGoHome,
  onGoToBilling,
  onSignIn,
}: SubscriptionWelcomeViewProps) {
  const { t } = useTranslation();

  if (!hasId) {
    return (
      <CheckoutResult
        actions={
          <Button onClick={onGoHome} size="lg">
            {t("billing.welcome.goHome")}
          </Button>
        }
        description={t("billing.welcome.missingDescription")}
        icon={CircleAlert}
        title={t("billing.welcome.missingTitle")}
      />
    );
  }

  if (!isLoading && error) {
    return (
      <CheckoutResult
        actions={
          <>
            <Button onClick={onGoHome} size="lg">
              {t("billing.welcome.goHome")}
            </Button>
            {error.message === "SUBSCRIPTION_FETCH_ERROR" && (
              <Button onClick={onRetry} size="lg" variant="outline">
                <RefreshCw aria-hidden="true" />
                {t("billing.welcome.retry")}
              </Button>
            )}
          </>
        }
        icon={CircleAlert}
        isError
        {...errorText(error.message, t)}
      />
    );
  }

  if (isLoading || !subscription) {
    return (
      <CheckoutResult icon={Clock} title={t("billing.welcome.loading")}>
        <PlanSummarySkeleton />
      </CheckoutResult>
    );
  }

  const { price } = subscription;
  const periodEnd = subscription.dates.nextPayment;
  const status = subscriptionStatusOf({
    status: subscription.status,
    currentPeriodEnd: periodEnd,
  });
  // Only these two may say that the Subscription is active; any other shows its status.
  const isActive = status === "active" || status === "trialing";
  const periodEndKey = periodEnd ? periodEndKeyOf(status, periodEnd) : null;

  const activeTitle =
    isSignedIn && userName
      ? t("billing.welcome.greeting", { name: userName.split(" ")[0] })
      : t("billing.welcome.success");
  const statusText = t("billing.welcome.currentStatus", {
    status: t(`billing.welcome.status.${subscription.status}`, subscription.status),
  });

  return (
    <CheckoutResult
      actions={
        isSignedIn ? (
          <>
            <Button onClick={onGoHome} size="lg">
              <Home aria-hidden="true" />
              {t("billing.welcome.goToDashboard")}
            </Button>
            <Button onClick={onGoToBilling} size="lg" variant="outline">
              <Receipt aria-hidden="true" />
              {t("billing.welcome.manageSubscription")}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onSignIn} size="lg">
              <LogIn aria-hidden="true" />
              {t("billing.welcome.signIn")}
            </Button>
            <Button onClick={onGoHome} size="lg" variant="outline">
              <Home aria-hidden="true" />
              {t("billing.welcome.goHome")}
            </Button>
          </>
        )
      }
      description={
        isActive
          ? t("billing.welcome.activated")
          : status === "pending"
            ? `${statusText} ${t("billing.welcome.pendingHint")}`
            : statusText
      }
      icon={isActive ? CircleCheck : Clock}
      title={isActive ? activeTitle : t("billing.welcome.neutralTitle")}
    >
      <PlanSummary
        badge={<PlanStatusBadge status={status} />}
        label={t("billing.welcome.yourPlan")}
        name={subscription.plan.name ?? t("billing.welcome.defaultPlanName")}
        note={
          periodEnd && periodEndKey ? (
            <p className="text-muted-foreground text-sm">
              {t(periodEndKey, { date: formatDate(periodEnd, { dateStyle: "long" }) })}
            </p>
          ) : null
        }
        price={
          price && {
            amount: price.amount,
            currency: price.currency,
            cadence: `/ ${frequencyLabel(price.frequency, price.frequencyType, t)}`,
          }
        }
      />
      <div className="space-y-2 text-sm">
        {subscription.paymentMethod && (
          <p>
            <span className="text-muted-foreground">
              {t("billing.welcome.paymentMethod")}
              {": "}
            </span>
            <span className="inline-block first-letter:uppercase">
              {subscription.paymentMethod.replace(/_/g, " ")}
            </span>
          </p>
        )}
        <p className="wrap-anywhere text-muted-foreground">
          {t("billing.welcome.reference", { id: subscription.id })}
        </p>
      </div>
    </CheckoutResult>
  );
}

/** `/subscription-welcome?preapproval_id=`: where a Payment provider returns after a checkout. */
export default function SubscriptionWelcome() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preapprovalId = searchParams.get("preapproval_id");
  const { data: session } = authClient.useSession();
  const { data: subscription, isLoading, error, refetch } = useSubscriptionDetails(preapprovalId);

  return (
    <main>
      <SubscriptionWelcomeView
        error={error}
        hasId={Boolean(preapprovalId)}
        isLoading={isLoading}
        isSignedIn={Boolean(session?.user)}
        onGoHome={() => navigate("/")}
        onGoToBilling={() => navigate("/billing")}
        onRetry={() => refetch()}
        onSignIn={() => navigate("/auth/sign-in")}
        subscription={subscription}
        userName={session?.user?.name || undefined}
      />
    </main>
  );
}
