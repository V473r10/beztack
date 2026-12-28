// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testI18n } from "@/test/translator";
import type { TwoFactorAction } from "../types/settings-state";
import { PasswordConfirmDialog } from "./password-confirm-dialog";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  document.elementFromPoint = () => null;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

type DialogProps = Partial<Parameters<typeof PasswordConfirmDialog>[0]>;

async function renderDialog(language: "en" | "es", action: TwoFactorAction, props?: DialogProps) {
  const i18n = await testI18n(language);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <PasswordConfirmDialog
          action={action}
          isSubmitting={false}
          onCancel={() => {}}
          onConfirm={() => {}}
          onPasswordChange={() => {}}
          open
          password="secret"
          {...props}
        />
      </I18nextProvider>,
    ),
  );
}

const description = () => document.querySelector("[data-slot=dialog-description]")?.textContent;
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const errorOf = (input: HTMLInputElement) =>
  document.getElementById(input.getAttribute("aria-describedby") ?? "")?.textContent;

describe("PasswordConfirmDialog", () => {
  it.each([
    ["en", "enable", "to turn on two-factor authentication."],
    ["en", "disable", "to turn off two-factor authentication."],
    ["en", "regenerate", "to get new backup codes."],
    ["es", "enable", "para activar la autenticación de dos factores."],
    ["es", "disable", "para desactivar la autenticación de dos factores."],
    ["es", "regenerate", "para obtener nuevos códigos de recuperación."],
  ] as const)("says in %s what the password is for: %s", async (language, action, sentence) => {
    await renderDialog(language, action);
    expect(description()).toContain(sentence);
    expect(description()).not.toMatch(/[{}]|passwordDialog/);
  });

  it("confirms on Enter, once, from the password", async () => {
    const onConfirm = vi.fn();
    await renderDialog("en", "enable", { onConfirm });
    expect(field("password-confirm").autocomplete).toBe("current-password");
    await act(async () => {
      field("password-confirm").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("explains a wrong password and a wrong code next to their fields", async () => {
    await renderDialog("en", "disable", { isPasswordWrong: true });
    expect(field("password-confirm").ariaInvalid).toBe("true");
    expect(errorOf(field("password-confirm"))).toContain("not your current password");
    expect(field("totp-code-confirm").ariaInvalid).toBe("false");

    await renderDialog("en", "disable", { isCodeWrong: true });
    expect(field("password-confirm").ariaInvalid).toBe("false");
    expect(field("totp-code-confirm").ariaInvalid).toBe("true");
    expect(errorOf(field("totp-code-confirm"))).toContain("That code did not work");
  });
});
