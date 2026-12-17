import { describe, expect, it } from "vitest";
import { translator } from "@/test/translator";
import { magicLinkError } from "./magic-link-errors";

describe("magicLinkError", () => {
  it.each([
    [
      "en",
      "INVALID_TOKEN",
      "This link didn't work",
      "This link expired or was already used. Request a new one.",
      "request-again",
    ],
    [
      "es",
      "INVALID_TOKEN",
      "Este link no funcionó",
      "Este link venció o ya se usó. Pedí uno nuevo.",
      "request-again",
    ],
    [
      "en",
      "failed_to_create_user",
      "This link didn't work",
      "We couldn't create your account. Request a new link and try again.",
      "request-again",
    ],
    [
      "es",
      "failed_to_create_user",
      "Este link no funcionó",
      "No pudimos crear tu cuenta. Pedí un link nuevo y probá de nuevo.",
      "request-again",
    ],
    [
      "en",
      "TWO_FACTOR_REQUIRED",
      "Your account needs your password",
      "Your account has two-factor authentication. Sign in with your password to enter your code.",
      "sign-in-with-password",
    ],
    [
      "es",
      "TWO_FACTOR_REQUIRED",
      "Tu cuenta pide contraseña",
      "Tu cuenta tiene autenticación de dos factores. Iniciá sesión con tu contraseña para ingresar tu código.",
      "sign-in-with-password",
    ],
    [
      "en",
      "new_user_signup_disabled",
      "This link didn't work",
      "New accounts can't be created right now. If you already have one, sign in with your password.",
      "sign-in-with-password",
    ],
    [
      "es",
      "new_user_signup_disabled",
      "Este link no funcionó",
      "Por ahora no se pueden crear cuentas nuevas. Si ya tenés una, iniciá sesión con tu contraseña.",
      "sign-in-with-password",
    ],
  ] as const)(
    "in %s, %s explains what happened and what to do",
    async (lng, code, title, message, action) => {
      const t = await translator(lng);
      const error = magicLinkError(code);

      expect(t(error.titleKey)).toBe(title);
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
      const error = magicLinkError("A_CODE_NO_ONE_SENDS");

      expect(t(error.messageKey)).toBe(message);
      expect(error.action).toBe("request-again");
    },
  );
});
