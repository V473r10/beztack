// PROTOTYPE (BZ-180), throwaway: billing in three strengths of "Two markets". Fake, no API calls.

import { Check, Download } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate, formatNumber, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  CURRENCY,
  CURRENT_PLAN_ID,
  type FakePlan,
  INVOICES,
  PLANS,
  RECOMMENDED_PLAN_ID,
  RENEWS_ON,
  USAGE,
  yearly,
} from "./fake-data";

type Period = "monthly" | "yearly";

const currentPlan = PLANS.find((plan) => plan.id === CURRENT_PLAN_ID) as FakePlan;
const longDate = (iso: string) => formatDate(`${iso}T12:00:00`, { dateStyle: "long" });
const shortDate = (iso: string) => formatDate(`${iso}T12:00:00`, { dateStyle: "medium" });
const price = (amount: number) => formatPrice(amount, CURRENCY);

// ---------- Shared pieces (content only; each option owns its layout) ----------

function PeriodTabs({ period, onChange }: { period: Period; onChange: (period: Period) => void }) {
  const { t } = useTranslation();
  return (
    <Tabs onValueChange={(value) => onChange(value as Period)} value={period}>
      <TabsList>
        <TabsTrigger value="monthly">{t("prototype.billing.monthly")}</TabsTrigger>
        <TabsTrigger value="yearly">
          {t("prototype.billing.yearly")}
          <span className="ml-1 rounded-sm bg-[var(--sun)] px-1.5 py-0.5 font-semibold text-[11px] text-[var(--navy)]">
            {t("prototype.billing.yearlySave")}
          </span>
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

function PlanFeatures({ plan }: { plan: FakePlan }) {
  const { t } = useTranslation();
  const items = [
    t("prototype.features.members", { count: plan.members }),
    t("prototype.features.storage", { count: plan.storageGb }),
    t("prototype.features.aiCalls", { count: formatNumber(plan.aiCalls) }),
    ...(plan.prioritySupport ? [t("prototype.features.support")] : []),
  ];
  return (
    <ul className="space-y-2 text-sm">
      {items.map((item) => (
        <li className="flex items-start gap-2" key={item}>
          <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {item}
        </li>
      ))}
    </ul>
  );
}

function planPrice(plan: FakePlan, period: Period) {
  return period === "monthly" ? plan.monthly : yearly(plan.monthly);
}

function PeriodSuffix({ period }: { period: Period }) {
  const { t } = useTranslation();
  return (
    <span className="text-muted-foreground text-sm">
      {period === "monthly" ? t("prototype.billing.perMonth") : t("prototype.billing.perYear")}
    </span>
  );
}

function PlanAction({ plan }: { plan: FakePlan }) {
  const { t } = useTranslation();
  if (plan.id === CURRENT_PLAN_ID) {
    return (
      <Button className="w-full" disabled variant="outline">
        {t("prototype.billing.yourPlan")}
      </Button>
    );
  }
  return (
    <Button className="w-full" variant={plan.id === RECOMMENDED_PLAN_ID ? "default" : "outline"}>
      {t("prototype.billing.choose", { plan: t(`prototype.plans.${plan.id}`) })}
    </Button>
  );
}

function UsageRows({ numberClassName }: { numberClassName?: string }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-5">
      {USAGE.map((row) => (
        <div className="space-y-2" key={row.id}>
          <div className="flex items-baseline justify-between gap-4 text-sm">
            <span>{t(`prototype.usage.${row.id}`)}</span>
            <span className={cn("tabular-nums", numberClassName)}>
              {t("prototype.billing.usageOf", {
                used: formatNumber(row.used),
                limit: formatNumber(row.limit),
              })}
            </span>
          </div>
          <Progress
            aria-label={t(`prototype.usage.${row.id}`)}
            value={(row.used / row.limit) * 100}
          />
        </div>
      ))}
    </div>
  );
}

function InvoicesTable() {
  const { t } = useTranslation();
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("prototype.billing.date")}</TableHead>
            <TableHead className="hidden sm:table-cell">{t("prototype.billing.number")}</TableHead>
            <TableHead className="text-right">{t("prototype.billing.amount")}</TableHead>
            <TableHead>{t("prototype.billing.status")}</TableHead>
            <TableHead>
              <span className="sr-only">{t("prototype.billing.download")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {INVOICES.map((invoice) => (
            <TableRow key={invoice.id}>
              <TableCell>{shortDate(invoice.date)}</TableCell>
              <TableCell className="hidden font-mono sm:table-cell">{invoice.id}</TableCell>
              <TableCell className="text-right tabular-nums">{price(invoice.amount)}</TableCell>
              <TableCell>
                <Badge variant="secondary">{t("prototype.billing.paid")}</Badge>
              </TableCell>
              <TableCell className="text-right">
                <Button aria-label={t("prototype.billing.download")} size="icon" variant="ghost">
                  <Download aria-hidden="true" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function RecommendedBadge() {
  const { t } = useTranslation();
  return (
    <span className="rounded-full bg-[var(--sun)] px-2.5 py-0.5 font-semibold text-[var(--navy)] text-xs">
      {t("prototype.billing.recommended")}
    </span>
  );
}

// ---------- A1 Subtle ----------

export function BillingA1() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>("monthly");

  return (
    <div className="container mx-auto space-y-8 px-4 py-8">
      <div>
        <h1 className="mb-2 font-bold text-3xl">{t("prototype.billing.title")}</h1>
        <p className="text-muted-foreground">{t("prototype.billing.description")}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardDescription>{t("prototype.billing.currentPlan")}</CardDescription>
            <CardTitle className="flex items-center gap-2 text-2xl">
              {t(`prototype.plans.${currentPlan.id}`)}
              <Badge>{t("prototype.billing.active")}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="font-semibold text-2xl tabular-nums">
              {price(currentPlan.monthly)} <PeriodSuffix period="monthly" />
            </p>
            <p className="text-muted-foreground text-sm">
              {t("prototype.billing.renews", { date: longDate(RENEWS_ON) })}
            </p>
          </CardContent>
          <CardFooter className="flex flex-wrap gap-2">
            <Button>{t("prototype.billing.manage")}</Button>
            <Button variant="ghost">{t("prototype.billing.cancel")}</Button>
          </CardFooter>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("prototype.billing.usage")}</CardTitle>
          </CardHeader>
          <CardContent>
            <UsageRows />
          </CardContent>
        </Card>
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-semibold text-xl">{t("prototype.billing.plans")}</h2>
            <p className="text-muted-foreground text-sm">
              {t("prototype.billing.plansDescription")}
            </p>
          </div>
          <PeriodTabs onChange={setPeriod} period={period} />
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          {PLANS.map((plan) => (
            <Card
              className={cn(plan.id === RECOMMENDED_PLAN_ID && "border-primary border-2")}
              key={plan.id}
            >
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2">
                  {t(`prototype.plans.${plan.id}`)}
                  {plan.id === RECOMMENDED_PLAN_ID ? <RecommendedBadge /> : null}
                </CardTitle>
                <CardDescription>{t(`prototype.plans.${plan.id}Blurb`)}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="font-semibold text-3xl tabular-nums">
                  {price(planPrice(plan, period))} <PeriodSuffix period={period} />
                </p>
                <PlanFeatures plan={plan} />
              </CardContent>
              <CardFooter className="mt-auto">
                <PlanAction plan={plan} />
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>{t("prototype.billing.invoices")}</CardTitle>
        </CardHeader>
        <CardContent>
          <InvoicesTable />
        </CardContent>
      </Card>
    </div>
  );
}

// ---------- A2 Balanced ----------

export function BillingA2() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>("monthly");

  return (
    <div className="container mx-auto space-y-8 px-4 py-8">
      <div>
        <h1 className="proto-display mb-2 text-5xl sm:text-6xl">{t("prototype.billing.title")}</h1>
        <p className="text-muted-foreground">{t("prototype.billing.description")}</p>
      </div>

      {/* Summary blocks as landing tiles. */}
      <div className="grid gap-4 lg:grid-cols-5">
        <section className="proto-tile proto-tile-navy flex flex-col gap-4 lg:col-span-2">
          <div className="flex items-center justify-between gap-2 font-bold text-sm">
            <span className="text-muted-foreground">{t("prototype.billing.currentPlan")}</span>
            <Badge>{t("prototype.billing.active")}</Badge>
          </div>
          <p className="proto-display text-5xl">{t(`prototype.plans.${currentPlan.id}`)}</p>
          <p className="flex items-baseline gap-1">
            <span className="proto-display text-4xl tabular-nums">
              {price(currentPlan.monthly)}
            </span>
            <PeriodSuffix period="monthly" />
          </p>
          <p className="text-muted-foreground text-sm">
            {t("prototype.billing.renews", { date: longDate(RENEWS_ON) })}
          </p>
          <div className="mt-auto flex flex-wrap gap-2">
            <Button>{t("prototype.billing.manage")}</Button>
            <Button className="text-white hover:text-white" variant="ghost">
              {t("prototype.billing.cancel")}
            </Button>
          </div>
        </section>

        <section className="proto-tile proto-tile-white lg:col-span-3">
          <h2 className="mb-5 font-bold text-sm">{t("prototype.billing.usage")}</h2>
          <div className="grid gap-6 sm:grid-cols-3">
            {USAGE.map((row) => (
              <div className="space-y-2" key={row.id}>
                <p className="text-muted-foreground text-sm">{t(`prototype.usage.${row.id}`)}</p>
                <p className="proto-display text-4xl tabular-nums">
                  {formatNumber(row.used)}
                  <span className="font-sans font-normal text-base text-muted-foreground">
                    {" / "}
                    {formatNumber(row.limit)}
                  </span>
                </p>
                <Progress
                  aria-label={t(`prototype.usage.${row.id}`)}
                  value={(row.used / row.limit) * 100}
                />
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="proto-display text-4xl">{t("prototype.billing.plans")}</h2>
            <p className="text-muted-foreground text-sm">
              {t("prototype.billing.plansDescription")}
            </p>
          </div>
          <PeriodTabs onChange={setPeriod} period={period} />
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          {PLANS.map((plan) => (
            <Card
              className={cn(plan.id === RECOMMENDED_PLAN_ID && "border-primary border-2")}
              key={plan.id}
            >
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2 text-lg">
                  {t(`prototype.plans.${plan.id}`)}
                  {plan.id === RECOMMENDED_PLAN_ID ? <RecommendedBadge /> : null}
                </CardTitle>
                <CardDescription>{t(`prototype.plans.${plan.id}Blurb`)}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="flex items-baseline gap-1">
                  <span className="proto-display text-5xl tabular-nums">
                    {price(planPrice(plan, period))}
                  </span>
                  <PeriodSuffix period={period} />
                </p>
                <PlanFeatures plan={plan} />
              </CardContent>
              <CardFooter className="mt-auto">
                <PlanAction plan={plan} />
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>

      {/* Tables stay plain in A2. */}
      <Card>
        <CardHeader>
          <CardTitle className="proto-display text-3xl">
            {t("prototype.billing.invoices")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <InvoicesTable />
        </CardContent>
      </Card>
    </div>
  );
}

// ---------- A3 Full ----------

export function BillingA3() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>("monthly");

  return (
    <div>
      <header className="proto-header-celeste">
        <div className="container mx-auto flex flex-wrap items-end justify-between gap-4 px-4 py-10 sm:py-14">
          <div>
            <h1 className="proto-display mb-3 text-6xl sm:text-7xl">
              {t("prototype.billing.title")}
            </h1>
            <p className="max-w-lg font-medium text-lg">{t("prototype.billing.description")}</p>
          </div>
          <Button size="lg">{t("prototype.billing.manage")}</Button>
        </div>
      </header>

      <div className="container mx-auto space-y-10 px-4 py-8">
        {/* Bento of summary tiles. */}
        <div className="grid gap-4 md:grid-cols-6">
          <section className="proto-tile proto-tile-navy flex flex-col gap-3 md:col-span-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="proto-display text-2xl text-muted-foreground">
                {t("prototype.billing.currentPlan")}
              </h2>
              <Badge>{t("prototype.billing.active")}</Badge>
            </div>
            <p className="proto-display text-7xl">{t(`prototype.plans.${currentPlan.id}`)}</p>
            <p className="flex items-baseline gap-1">
              <span className="proto-display text-4xl tabular-nums">
                {price(currentPlan.monthly)}
              </span>
              <PeriodSuffix period="monthly" />
            </p>
            <p className="text-muted-foreground text-sm">
              {t("prototype.billing.renews", { date: longDate(RENEWS_ON) })}
            </p>
            <Button className="mt-auto w-fit text-white hover:text-white" variant="ghost">
              {t("prototype.billing.cancel")}
            </Button>
          </section>

          <section className="proto-tile proto-tile-sun flex flex-col justify-center gap-2 md:col-span-3">
            <h2 className="proto-display text-2xl">{t("prototype.billing.nextInvoice")}</h2>
            <p className="proto-display text-6xl tabular-nums">{price(currentPlan.monthly)}</p>
            <p className="font-medium">
              {t("prototype.billing.nextInvoiceOn", { date: longDate(RENEWS_ON) })}
            </p>
          </section>

          <section className="proto-tile proto-tile-celeste md:col-span-6">
            <h2 className="proto-display mb-5 text-3xl">{t("prototype.billing.usage")}</h2>
            <div className="grid gap-6 sm:grid-cols-3">
              {USAGE.map((row) => (
                <div className="space-y-2" key={row.id}>
                  <h3 className="proto-display text-xl">{t(`prototype.usage.${row.id}`)}</h3>
                  <p className="proto-display text-5xl tabular-nums">
                    {formatNumber(row.used)}
                    <span className="font-sans font-medium text-base">
                      {" / "}
                      {formatNumber(row.limit)}
                    </span>
                  </p>
                  <Progress
                    aria-label={t(`prototype.usage.${row.id}`)}
                    className="bg-white/60"
                    value={(row.used / row.limit) * 100}
                  />
                </div>
              ))}
            </div>
          </section>
        </div>

        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="proto-display text-5xl">{t("prototype.billing.plans")}</h2>
              <p className="text-muted-foreground">{t("prototype.billing.plansDescription")}</p>
            </div>
            <PeriodTabs onChange={setPeriod} period={period} />
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {PLANS.map((plan) => (
              <article
                className={cn(
                  "proto-tile flex flex-col gap-4",
                  plan.id === RECOMMENDED_PLAN_ID ? "proto-tile-navy" : "proto-tile-white",
                )}
                key={plan.id}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="proto-display text-3xl">{t(`prototype.plans.${plan.id}`)}</h3>
                  {plan.id === RECOMMENDED_PLAN_ID ? <RecommendedBadge /> : null}
                </div>
                <p className="text-muted-foreground text-sm">
                  {t(`prototype.plans.${plan.id}Blurb`)}
                </p>
                <p className="flex items-baseline gap-1">
                  <span className="proto-display text-5xl tabular-nums">
                    {price(planPrice(plan, period))}
                  </span>
                  <PeriodSuffix period={period} />
                </p>
                <PlanFeatures plan={plan} />
                <div className="mt-auto pt-2">
                  <PlanAction plan={plan} />
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="proto-tile proto-tile-white">
          <h2 className="proto-display mb-4 text-4xl">{t("prototype.billing.invoices")}</h2>
          <InvoicesTable />
        </section>
      </div>
    </div>
  );
}
