import { organization } from "better-auth/plugins";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { translator } from "@/test/translator";
import { AuthResultError } from "./auth-error-messages";
import { setTranslateSource } from "./i18n/translate";
import { organizationErrorMessage } from "./organization-errors";

const FALLBACK = "organizations.errors.removeMember";

const messageFor = (error: { code?: string; message?: string; status?: number }) =>
  organizationErrorMessage(new AuthResultError(error), FALLBACK);

/** Codes of better-auth features this app does not use: custom roles, active teams. */
const UNUSED = /_ROLES?$|ROLE_|_AC_|INVALID_RESOURCE|ACTIVE_TEAM|TEAM_ID/;
const USED_ROLE_CODES = ["ROLE_NOT_FOUND", "YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE"];

describe.each(["en", "es"] as const)("organizationErrorMessage in %s", (language) => {
  beforeEach(async () => setTranslateSource({ t: await translator(language) }));
  afterEach(() => setTranslateSource(undefined));

  it("has its own message for every organization error of the installed better-auth", async () => {
    const fallback = (await translator(language))(FALLBACK);
    const codes = Object.keys(organization().$ERROR_CODES).filter(
      (code) => !UNUSED.test(code) || USED_ROLE_CODES.includes(code),
    );

    expect(codes).toContain("MEMBER_NOT_FOUND");
    for (const code of codes) {
      const message = messageFor({ code, message: "Raw server text" });
      expect(message, code).not.toBe(fallback);
      expect(message, code).not.toMatch(/Raw server text|^organizations\./);
    }
  });

  it("explains a rate limit, which carries no code", async () => {
    const t = await translator(language);
    expect(messageFor({ status: 429, message: "Too many requests." })).toBe(
      t("notifications.auth.errors.tooManyRequests"),
    );
  });

  it.each([{ code: "toString" }, { code: "FUTURE_ERROR", message: "Raw" }, { status: 500 }])(
    "uses the action's message for %o",
    async (error) => {
      expect(messageFor(error)).toBe((await translator(language))(FALLBACK));
    },
  );
});
