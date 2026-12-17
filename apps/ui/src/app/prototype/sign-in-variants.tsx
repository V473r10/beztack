// PROTOTYPE (BZ-180), throwaway: sign-in in three strengths of "Two markets". Fake, no API calls.

import { FlaskConical, Mail } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { APP_NAME, TEST_CARDS, TEST_CARDS_PROVIDER } from "./fake-data";

// ---------- Shared pieces (content only; each option owns its layout) ----------

function SignInFields({ idPrefix }: { idPrefix: string }) {
  const { t } = useTranslation();
  return (
    <form className="space-y-4" onSubmit={(event) => event.preventDefault()}>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-email`}>{t("prototype.signIn.email")}</Label>
        <Input
          autoComplete="email"
          id={`${idPrefix}-email`}
          placeholder="vos@empresa.com.uy"
          type="email"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-password`}>{t("prototype.signIn.password")}</Label>
        <Input autoComplete="current-password" id={`${idPrefix}-password`} type="password" />
      </div>
      <Button className="w-full" type="submit">
        {t("prototype.signIn.submit")}
      </Button>
      <div className="flex items-center gap-3 text-muted-foreground text-xs">
        <span className="h-px flex-1 bg-border" />
        {t("prototype.signIn.or")}
        <span className="h-px flex-1 bg-border" />
      </div>
      <Button className="w-full" type="button" variant="outline">
        <Mail aria-hidden="true" />
        {t("prototype.signIn.magicLink")}
      </Button>
    </form>
  );
}

function SignInLinks({ linkClassName }: { linkClassName?: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-2 text-sm">
      <p>
        <span className="mr-1 text-muted-foreground">{t("prototype.signIn.noAccount")}</span>
        <a
          className={cn("font-medium underline-offset-4 hover:underline", linkClassName)}
          href="#sign-up"
        >
          {t("prototype.signIn.signUp")}
        </a>
      </p>
      <a
        className={cn("font-medium underline-offset-4 hover:underline", linkClassName)}
        href="#forgot"
      >
        {t("prototype.signIn.forgot")}
      </a>
    </div>
  );
}

function TestCards({ itemClassName }: { itemClassName?: string }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3 text-sm">
      <p>{t("prototype.demo.intro")}</p>
      <p className="font-semibold">
        {t("prototype.demo.cardsTitle", { provider: TEST_CARDS_PROVIDER })}
      </p>
      <ul className="space-y-2">
        {TEST_CARDS.map((card) => (
          <li className={cn("rounded-md border p-3", itemClassName)} key={card.id}>
            <p className="font-medium">
              {card.brand} {"·"}{" "}
              {card.outcome === "approved"
                ? t("prototype.demo.approved")
                : t("prototype.demo.declined")}
            </p>
            <code className="block font-mono text-base tracking-wide">{card.number}</code>
            <p className="text-muted-foreground">
              {t("prototype.demo.details", {
                expiry: card.expiry,
                cvc: card.cvc,
                holder: card.holder,
              })}
            </p>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground">{t("prototype.demo.reset")}</p>
    </div>
  );
}

/** Collapsed demo panel for phones, under the form (as the real auth layout does). */
function CompactDemo({
  className,
  titleClassName,
}: {
  className?: string;
  titleClassName?: string;
}) {
  const { t } = useTranslation();
  return (
    <details className={cn("rounded-lg border bg-card p-4 text-card-foreground", className)}>
      <summary
        className={cn("flex cursor-pointer items-center gap-2 font-semibold", titleClassName)}
      >
        <FlaskConical aria-hidden="true" className="size-4" />
        {t("prototype.demo.title")}
      </summary>
      <div className="mt-3">
        <TestCards />
      </div>
    </details>
  );
}

function Footer({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <p className={cn("text-sm", className)}>
      {t("prototype.brand.footer", { year: new Date().getFullYear(), appName: APP_NAME })}
    </p>
  );
}

function TwoColumns({ brand, children }: { brand: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      {brand}
      <div className="flex w-full items-center justify-center p-6 pb-24 sm:p-8 sm:pb-24 lg:w-1/2">
        <div className="w-full max-w-md space-y-8">{children}</div>
      </div>
    </div>
  );
}

// ---------- A1 Subtle ----------

export function SignInA1() {
  const { t } = useTranslation();
  return (
    <TwoColumns
      brand={
        <aside className="hidden w-1/2 flex-col justify-between border-r bg-muted p-12 lg:flex">
          <div>
            <p className="mb-3 font-bold text-3xl">{APP_NAME}</p>
            <p className="max-w-sm text-muted-foreground">{t("prototype.brand.tagline")}</p>
          </div>
          <section
            aria-label={t("prototype.demo.title")}
            className="max-w-lg rounded-lg border bg-card p-5 text-card-foreground"
          >
            <p className="mb-3 flex items-center gap-2 font-semibold text-lg">
              <FlaskConical aria-hidden="true" className="size-5" />
              {t("prototype.demo.title")}
            </p>
            <TestCards />
          </section>
          <Footer className="text-muted-foreground" />
        </aside>
      }
    >
      <p className="text-center font-bold text-2xl lg:hidden">{APP_NAME}</p>
      <div className="space-y-1 text-center">
        <h1 className="font-semibold text-2xl tracking-tight">{t("prototype.signIn.title")}</h1>
        <p className="text-muted-foreground text-sm">{t("prototype.signIn.description")}</p>
      </div>
      <Card>
        <CardContent>
          <SignInFields idPrefix="a1" />
        </CardContent>
        <CardFooter>
          <SignInLinks />
        </CardFooter>
      </Card>
      <CompactDemo className="lg:hidden" />
    </TwoColumns>
  );
}

// ---------- A2 Balanced ----------

export function SignInA2() {
  const { t } = useTranslation();
  return (
    <TwoColumns
      brand={
        <aside className="hidden w-1/2 p-4 lg:flex">
          <div className="proto-tile proto-tile-navy flex w-full flex-col justify-between gap-8 p-10">
            <div>
              <p className="proto-display mb-4 text-7xl">{APP_NAME}</p>
              <p className="max-w-sm text-lg text-muted-foreground">
                {t("prototype.brand.tagline")}
              </p>
            </div>
            <section
              aria-label={t("prototype.demo.title")}
              className="proto-tile proto-tile-white max-w-lg"
            >
              <p className="mb-3 flex items-center gap-2 font-bold text-lg">
                <FlaskConical aria-hidden="true" className="size-5" />
                {t("prototype.demo.title")}
              </p>
              <TestCards />
            </section>
            <Footer className="text-muted-foreground" />
          </div>
        </aside>
      }
    >
      <p className="proto-display text-center text-5xl lg:hidden">{APP_NAME}</p>
      <div className="space-y-2 text-center">
        <h1 className="proto-display text-5xl">{t("prototype.signIn.title")}</h1>
        <p className="text-muted-foreground">{t("prototype.signIn.description")}</p>
      </div>
      {/* Forms stay plain in A2. */}
      <Card>
        <CardContent>
          <SignInFields idPrefix="a2" />
        </CardContent>
        <CardFooter>
          <SignInLinks />
        </CardFooter>
      </Card>
      <CompactDemo className="lg:hidden" />
    </TwoColumns>
  );
}

// ---------- A3 Full ----------

export function SignInA3() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto grid min-h-screen max-w-6xl gap-4 p-4 pb-24 sm:p-6 sm:pb-24 lg:grid-cols-6 lg:content-center">
      <section className="proto-tile proto-tile-celeste flex flex-col justify-between gap-6 lg:col-span-3 lg:row-span-2 lg:p-10">
        <p className="proto-display text-5xl sm:text-6xl lg:text-8xl">{APP_NAME}</p>
        <p className="max-w-md font-medium text-lg sm:text-xl">{t("prototype.brand.tagline")}</p>
        <Footer className="hidden lg:block" />
      </section>

      <section className="proto-tile proto-tile-navy space-y-6 lg:col-span-3 lg:p-8">
        <div className="space-y-2">
          <h1 className="proto-display text-5xl">{t("prototype.signIn.title")}</h1>
          <p className="text-muted-foreground">{t("prototype.signIn.description")}</p>
        </div>
        <SignInFields idPrefix="a3" />
        <SignInLinks linkClassName="proto-link hover:no-underline" />
      </section>

      <section
        aria-label={t("prototype.demo.title")}
        className="proto-tile proto-tile-sun hidden lg:col-span-3 lg:block"
      >
        <h2 className="proto-display mb-3 flex items-center gap-2 text-3xl">
          <FlaskConical aria-hidden="true" className="size-6" />
          {t("prototype.demo.title")}
        </h2>
        <TestCards itemClassName="border-[color:var(--navy)]/25 bg-white/40" />
      </section>

      <CompactDemo
        className="proto-tile proto-tile-sun border-0 lg:hidden"
        titleClassName="proto-display text-2xl"
      />
      <Footer className="text-center text-muted-foreground lg:hidden" />
    </div>
  );
}
