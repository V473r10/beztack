import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

type CheckoutResultProps = {
  icon: LucideIcon;
  /** Something went wrong: the icon takes the error color. */
  isError?: boolean;
  title: string;
  description?: ReactNode;
  /** The ruled card; without it the screen is only a message. */
  children?: ReactNode;
  actions?: ReactNode;
};

/** One layout for every state of the checkout screens: what happened, the plan, what to do next. */
export function CheckoutResult({
  icon: Icon,
  isError = false,
  title,
  description,
  children,
  actions,
}: CheckoutResultProps) {
  return (
    // The bottom padding is for the demo banner, which would cover the last button on a phone.
    <div className="mx-auto w-full max-w-2xl space-y-8 px-4 pt-10 pb-24 lg:pt-16">
      <div className="space-y-4">
        <Icon aria-hidden="true" className={cn("size-10", isError && "text-destructive")} />
        <h1 className="wrap-anywhere pb-1 font-black text-4xl leading-none lg:text-5xl">{title}</h1>
        {description && <p className="text-lg text-muted-foreground">{description}</p>}
      </div>
      {children && (
        <Card>
          <CardContent className="space-y-8">{children}</CardContent>
        </Card>
      )}
      {actions && <div className="flex flex-col gap-3 sm:flex-row">{actions}</div>}
    </div>
  );
}

type PlanSummaryProps = {
  label: string;
  name: string;
  badge?: ReactNode;
  /** `amount` is in minor units; `cadence` is the text after it, such as "/ month". */
  price?: { amount: number; currency?: string; cadence: string } | null;
  /** The date that matters. */
  note?: ReactNode;
};

/** The plan the screen is about, with what it costs. */
export function PlanSummary({ label, name, badge, price, note }: PlanSummaryProps) {
  return (
    <Card variant="tile">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-sm">{label}</h2>
        {badge}
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="wrap-anywhere font-black font-display text-5xl leading-none">{name}</p>
        {price && (
          <p>
            <span className="font-black font-display text-4xl tabular-nums leading-none">
              {formatPrice(price.amount, price.currency)}
            </span>{" "}
            <span className="text-muted-foreground text-sm">{price.cadence}</span>
          </p>
        )}
        {note}
      </CardContent>
    </Card>
  );
}

export function PlanSummarySkeleton() {
  return (
    <Card variant="tile">
      <CardHeader>
        <Skeleton className="h-5 w-24" />
      </CardHeader>
      <CardContent className="space-y-3">
        <Skeleton className="h-12 w-40" />
        <Skeleton className="h-9 w-32" />
      </CardContent>
    </Card>
  );
}
