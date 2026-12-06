import { currencyDecimals, formatMinorUnits, majorToMinor } from "@beztack/payments/money";
import i18next from "i18next";
import { env } from "@/env";

/**
 * Locale-aware formatting for the UI.
 *
 * Everything defaults to the project's regional configuration
 * (`VITE_DEFAULT_LOCALE`, `VITE_DEFAULT_CURRENCY`); there is no built-in
 * regional default. A value that carries its own currency always keeps it.
 */

function projectLocale(): string {
  return env.VITE_DEFAULT_LOCALE;
}

function resolveCurrency(currency: string | null | undefined): string {
  return (currency || env.VITE_DEFAULT_CURRENCY).trim().toUpperCase();
}

const warnedCurrencies = new Set<string>();

/** Logs a bad currency code once, so a list of rows with the same bad code does not flood the console. */
function warnUnknownCurrencyOnce(currency: string): void {
  if (warnedCurrencies.has(currency)) {
    return;
  }
  warnedCurrencies.add(currency);
  // biome-ignore lint/suspicious/noConsole: a price with an unknown currency is a data problem worth one line
  console.warn(`Unknown currency code ${JSON.stringify(currency)}: showing the raw amount`);
}

type LanguageSource = { resolvedLanguage?: string; language?: string };

let languageSource: LanguageSource | undefined;

/**
 * Tells the formatters which i18n instance holds the user's language. The app builds its own
 * instance (`createInstance()`), so the default i18next singleton never learns the language.
 * Pass `undefined` to go back to the singleton.
 */
export function setFormatLanguageSource(source: LanguageSource | undefined): void {
  languageSource = source;
}

/**
 * The language the user chose, as a BCP 47 tag for `Intl`. When the project
 * locale is a region of that same language (`es` and `es-UY`), the region
 * wins, so "US$ 9,00" reads the way the project's market writes it. Before
 * i18n is initialised (tests, first paint) the project locale applies.
 */
function activeLocale(): string {
  const language =
    (languageSource ?? i18next).resolvedLanguage || (languageSource ?? i18next).language;
  const project = projectLocale();
  if (!language) {
    return project;
  }
  const projectLanguage = project?.split("-")[0];
  return projectLanguage === language ? project : language;
}

/**
 * Format a price given as integer minor units plus a currency code
 * (`900`, `"USD"` -> `$9.00` in English, `US$ 9,00` in Spanish; ADR 0007).
 *
 * The language is the active i18n language unless `locale` says otherwise.
 * Currency precedence: the price's own `currency`, then the project default.
 * The code is upper-cased first (`usd` is `USD`). A code that is not in the
 * ISO 4217 table never throws, because a single bad row would blank the whole
 * page: the number is shown next to the code (`900 XYZ`) and the problem is
 * logged once.
 */
export function formatPrice(
  amount: number,
  currency?: string | null,
  locale: string = activeLocale(),
): string {
  const resolved = resolveCurrency(currency);
  try {
    currencyDecimals(resolved);
  } catch {
    warnUnknownCurrencyOnce(resolved);
    return `${formatNumber(amount, undefined, locale)} ${resolved}`;
  }
  return formatMinorUnits(amount, resolved, locale);
}

/**
 * Format a decimal amount read straight from a Mercado Pago payload
 * (`transaction_amount: 9.99`, or the same as a string in a webhook event).
 * Mercado Pago is the one provider that still speaks major units, so this is
 * the UI's edge for its raw data: it converts once to minor units and formats
 * like any other price. Prices from Beztack's own API never go through here.
 */
export function formatMercadoPagoAmount(
  amount: number | string,
  currency?: string | null,
  locale: string = activeLocale(),
): string {
  const major = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  const resolved = resolveCurrency(currency);
  try {
    currencyDecimals(resolved);
  } catch {
    warnUnknownCurrencyOnce(resolved);
    return `${formatNumber(major, undefined, locale)} ${resolved}`;
  }
  return formatPrice(
    majorToMinor(major, resolved, { rounding: "half-away-from-zero" }),
    resolved,
    locale,
  );
}

/** Format a date (or ISO string) in the language the user chose (the project locale before one is set). */
export function formatDate(
  date: Date | string | number,
  options?: Intl.DateTimeFormatOptions,
  locale: string = activeLocale(),
): string {
  return new Intl.DateTimeFormat(locale, options).format(new Date(date));
}

/** Format a plain number (counts, limits) in the language the user chose. */
export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale: string = activeLocale(),
): string {
  return new Intl.NumberFormat(locale, options).format(value);
}

const BYTE_UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte", "petabyte"] as const;
const BYTES_PER_UNIT = 1024;

/**
 * Format a size in bytes (a Storage quota, a File) in the largest binary unit
 * that fits, e.g. "1.5 MB" for 1,572,864 bytes, in the language the user chose.
 */
export function formatBytes(bytes: number, locale: string = activeLocale()): string {
  let value = bytes;
  let unit = 0;
  while (Math.abs(value) >= BYTES_PER_UNIT && unit < BYTE_UNITS.length - 1) {
    value /= BYTES_PER_UNIT;
    unit += 1;
  }
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: BYTE_UNITS[unit],
    maximumFractionDigits: 1,
  }).format(value);
}

/** The Pricing catalog limit that holds a tier's storage, in bytes. */
export const STORAGE_BYTES_LIMIT = "storageBytes";

/**
 * Format one Pricing catalog limit's value: storage as a size, every other
 * limit as a count. Unlimited (`-1`) is left to the caller, which shows it its own way.
 */
export function formatLimit(key: string, value: number, locale: string = activeLocale()): string {
  return key === STORAGE_BYTES_LIMIT
    ? formatBytes(value, locale)
    : formatNumber(value, undefined, locale);
}

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86_400;
const SECONDS_PER_MONTH = 2_592_000; // 30 days
const SECONDS_PER_YEAR = 31_536_000; // 365 days
const MILLISECONDS_PER_SECOND = 1000;

const RELATIVE_UNITS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", SECONDS_PER_YEAR],
  ["month", SECONDS_PER_MONTH],
  ["day", SECONDS_PER_DAY],
  ["hour", SECONDS_PER_HOUR],
  ["minute", SECONDS_PER_MINUTE],
];

/**
 * Format a date relative to now in the language the user chose (the project
 * locale before one is set), e.g. "in 3 days" or "2 hours ago", using the
 * largest unit that fits.
 */
export function formatRelativeFromNow(
  date: Date | string | number,
  locale: string = activeLocale(),
): string {
  const diffSeconds = (new Date(date).getTime() - Date.now()) / MILLISECONDS_PER_SECOND;
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

  for (const [unit, secondsPerUnit] of RELATIVE_UNITS) {
    if (Math.abs(diffSeconds) >= secondsPerUnit) {
      return formatter.format(Math.round(diffSeconds / secondsPerUnit), unit);
    }
  }

  return formatter.format(Math.round(diffSeconds), "second");
}
