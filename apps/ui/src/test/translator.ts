import i18next, { type i18n as I18n, type TFunction } from "i18next";
import en from "@/lib/i18n/locales/en.json";
import es from "@/lib/i18n/locales/es.json";

/** An i18next instance with the app's real translations in `lng`, for `I18nextProvider`. */
export async function testI18n(lng: "en" | "es"): Promise<I18n> {
  const instance = i18next.createInstance();
  await instance.init({
    lng,
    resources: { en: { translation: en }, es: { translation: es } },
    interpolation: { escapeValue: false },
  });
  return instance;
}

/** `t` with the app's real translations in `lng`, for asserting what a visitor reads. */
export async function translator(lng: "en" | "es"): Promise<TFunction> {
  return (await testI18n(lng)).t;
}
