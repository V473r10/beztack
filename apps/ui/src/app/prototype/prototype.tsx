/*
 * PROTOTYPE (BZ-180), throwaway: never merged to main.
 *
 * Question: how strongly should the "Two markets" landing brand show inside the app?
 * Three options of sign-in and billing on /prototype, switchable with
 * `?variant=A1|A2|A3&screen=sign-in|billing` or the bar at the bottom (← → keys too).
 * Real Shadcn components, fake data, no API calls.
 */

import { ChevronLeft, ChevronRight, Languages, Moon, Sun } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { useTheme } from "@/hooks/use-theme";
import { BillingA1, BillingA2, BillingA3 } from "./billing-variants";
import { SignInA1, SignInA2, SignInA3 } from "./sign-in-variants";
import "./prototype.css";

const VARIANTS = ["A1", "A2", "A2-flat", "A2-ink", "A2-tonal", "A2-ruled", "A3"] as const;
type Variant = (typeof VARIANTS)[number];
type Screen = "sign-in" | "billing";

// The A2 skins reuse A2's layout; only `data-skin` (prototype.css) changes corners and surfaces.
const SCREENS = {
  "sign-in": {
    A1: SignInA1,
    A2: SignInA2,
    "A2-flat": SignInA2,
    "A2-ink": SignInA2,
    "A2-tonal": SignInA2,
    "A2-ruled": SignInA2,
    A3: SignInA3,
  },
  billing: {
    A1: BillingA1,
    A2: BillingA2,
    "A2-flat": BillingA2,
    "A2-ink": BillingA2,
    "A2-tonal": BillingA2,
    "A2-ruled": BillingA2,
    A3: BillingA3,
  },
} as const;

const skinOf = (variant: Variant) =>
  variant.startsWith("A2-") ? variant.slice("A2-".length) : undefined;

const FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Big+Shoulders:opsz,wght@10..72,100..900&family=Hanken+Grotesk:wght@400;500;700&display=swap";

function useBrandFonts() {
  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = FONTS_HREF;
    link.id = "prototype-fonts";
    document.head.append(link);
    return () => link.remove();
  }, []);
}

function useIsDark() {
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const observer = new MutationObserver(() =>
      setIsDark(document.documentElement.classList.contains("dark")),
    );
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return isDark;
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.matches("input, textarea, select") || target.isContentEditable)
  );
}

export default function RevampPrototype() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const { setTheme } = useTheme();
  const isDark = useIsDark();
  useBrandFonts();

  const variant: Variant = VARIANTS.includes(params.get("variant") as Variant)
    ? (params.get("variant") as Variant)
    : "A1";
  const screen: Screen = params.get("screen") === "billing" ? "billing" : "sign-in";

  const update = useCallback(
    (next: { variant?: Variant; screen?: Screen }) => {
      setParams(
        {
          variant: next.variant ?? variant,
          screen: next.screen ?? screen,
        },
        { replace: true },
      );
    },
    [setParams, variant, screen],
  );

  const step = useCallback(
    (delta: number) => {
      const index = VARIANTS.indexOf(variant);
      update({ variant: VARIANTS[(index + delta + VARIANTS.length) % VARIANTS.length] });
    },
    [variant, update],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.altKey || event.metaKey || event.ctrlKey) {
        return;
      }
      if (event.key === "ArrowLeft") {
        step(-1);
      } else if (event.key === "ArrowRight") {
        step(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const Screen = SCREENS[screen][variant];
  const language = i18n.language.startsWith("es") ? "es" : "en";

  return (
    <>
      <title>{`${t("prototype.switcher.label")} ${variant} · ${screen}`}</title>
      <div
        className={screen === "billing" ? "proto pb-24" : "proto"}
        data-skin={skinOf(variant)}
        data-variant={variant}
        key={variant}
      >
        <Screen />
      </div>

      {/* The bar is the prototype's tool, not part of the design: plain black and white on purpose. */}
      <nav
        aria-label={t("prototype.switcher.label")}
        className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full bg-neutral-950 p-1 font-sans text-sm text-white shadow-2xl ring-1 ring-white/20"
      >
        <button
          aria-label={t("prototype.switcher.previous")}
          className="rounded-full p-2 hover:bg-white/15"
          onClick={() => step(-1)}
          type="button"
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="whitespace-nowrap text-center font-semibold tabular-nums sm:min-w-44">
          {variant}{" "}
          <span className="hidden font-normal text-white/75 sm:inline">
            {t(`prototype.variants.${variant}`)}
          </span>
        </span>
        <button
          aria-label={t("prototype.switcher.next")}
          className="rounded-full p-2 hover:bg-white/15"
          onClick={() => step(1)}
          type="button"
        >
          <ChevronRight className="size-4" />
        </button>
        <span className="mx-1 h-5 w-px bg-white/25" />
        <button
          className="whitespace-nowrap rounded-full px-3 py-1.5 hover:bg-white/15"
          onClick={() => update({ screen: screen === "sign-in" ? "billing" : "sign-in" })}
          type="button"
        >
          {screen === "sign-in" ? t("prototype.switcher.billing") : t("prototype.switcher.signIn")}
        </button>
        <button
          aria-label={t("prototype.switcher.toggleTheme")}
          className="rounded-full p-2 hover:bg-white/15"
          onClick={() => setTheme(isDark ? "light" : "dark")}
          type="button"
        >
          {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
        <button
          aria-label={t("prototype.switcher.toggleLanguage")}
          className="flex items-center gap-1 rounded-full px-2 py-1.5 uppercase hover:bg-white/15"
          onClick={() => i18n.changeLanguage(language === "es" ? "en" : "es")}
          type="button"
        >
          <Languages className="size-4" />
          {language}
        </button>
      </nav>
    </>
  );
}
