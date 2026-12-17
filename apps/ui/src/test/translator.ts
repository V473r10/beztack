import i18next, { type TFunction } from "i18next";
import en from "@/lib/i18n/locales/en.json";
import es from "@/lib/i18n/locales/es.json";

/** `t` with the app's real translations in `lng`, for asserting what a visitor reads. */
export async function translator(lng: "en" | "es"): Promise<TFunction> {
  const instance = i18next.createInstance();
  await instance.init({
    lng,
    resources: { en: { translation: en }, es: { translation: es } },
    interpolation: { escapeValue: false },
  });
  return instance.t;
}
