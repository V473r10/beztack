import i18next, { type TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import en from "@/lib/i18n/locales/en.json";
import es from "@/lib/i18n/locales/es.json";
import { magicLinkError } from "./magic-link-errors";

async function translator(lng: "en" | "es"): Promise<TFunction> {
  const instance = i18next.createInstance();
  await instance.init({
    lng,
    resources: { en: { translation: en }, es: { translation: es } },
    interpolation: { escapeValue: false },
  });
  return instance.t;
}

describe("magicLinkError", () => {
  it.each([
    [
      "en",
      "INVALID_TOKEN",
      "This link expired or was already used. Request a new one.",
      "request-again",
    ],
    ["es", "INVALID_TOKEN", "Este link venció o ya se usó. Pedí uno nuevo.", "request-again"],
    [
      "en",
      "failed_to_create_user",
      "We couldn't create your account. Request a new link and try again.",
      "request-again",
    ],
    [
      "es",
      "failed_to_create_user",
      "No pudimos crear tu cuenta. Pedí un link nuevo y probá de nuevo.",
      "request-again",
    ],
    [
      "en",
      "TWO_FACTOR_REQUIRED",
      "Your account has two-factor authentication. Sign in with your password to enter your code.",
      "sign-in-with-password",
    ],
    [
      "es",
      "TWO_FACTOR_REQUIRED",
      "Tu cuenta tiene autenticación de dos factores. Iniciá sesión con tu contraseña para ingresar tu código.",
      "sign-in-with-password",
    ],
  ] as const)(
    "in %s, %s explains what happened and what to do",
    async (lng, code, message, action) => {
      const t = await translator(lng);
      const error = magicLinkError(code);

      expect(t(error.messageKey)).toBe(message);
      expect(error.action).toBe(action);
    },
  );

  it.each([
    ["en", "We couldn't sign you in with this link. Request a new one."],
    ["es", "No pudimos iniciar tu sesión con este link. Pedí uno nuevo."],
  ] as const)(
    "in %s, an unknown code gets a generic message and a new link",
    async (lng, message) => {
      const t = await translator(lng);
      const error = magicLinkError("failed_to_create_session");

      expect(t(error.messageKey)).toBe(message);
      expect(error.action).toBe("request-again");
    },
  );
});
