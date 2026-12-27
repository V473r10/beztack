// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testI18n } from "@/test/translator";
import { Settings } from "./settings";

const api = vi.hoisted(() => ({
  /** What the API holds: the session answers with it, as after a real change. */
  twoFactorEnabled: false,
  getSession: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  verifyTotp: vi.fn(),
  generateBackupCodes: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock("@/env", () => ({
  env: { VITE_DEFAULT_CURRENCY: "USD", VITE_DEFAULT_LOCALE: "en-US" },
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    getSession: api.getSession,
    twoFactor: {
      enable: api.enable,
      disable: api.disable,
      verifyTotp: api.verifyTotp,
      generateBackupCodes: api.generateBackupCodes,
    },
  },
}));
vi.mock("sonner", () => ({ toast: api.toast }));
vi.mock("@/components/organizations", () => ({ UserInvitations: () => null }));
vi.mock("@/components/theme-selector", () => ({ ThemeSelector: () => null }));
vi.mock("./hooks/use-settings-tour", () => ({ useSettingsTour: () => {} }));
vi.mock("qrcode.react", () => ({ QRCodeCanvas: () => null }));

const WRONG_PASSWORD = {
  data: null,
  error: { status: 400, code: "INVALID_PASSWORD", message: "Invalid password" },
};
const WRONG_CODE = {
  data: null,
  error: { status: 401, code: "INVALID_CODE", message: "Invalid code" },
};
/** better-auth's rate limiter sends no code. */
const RATE_LIMITED = {
  data: null,
  error: { status: 429, message: "Too many requests. Please try again later." },
};
const WRONG_PASSWORD_ES = "Contraseña inválida. Por favor, intentá de nuevo.";

let container: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;

beforeEach(() => {
  vi.resetAllMocks();
  api.twoFactorEnabled = false;
  api.getSession.mockImplementation(async () => ({
    data: {
      user: { name: "Ada", email: "ada@example.com", twoFactorEnabled: api.twoFactorEnabled },
    },
  }));
  api.enable.mockResolvedValue({
    data: { totpURI: "otpauth://totp/x", backupCodes: ["AAAAA-BBBBB"] },
    error: null,
  });
  api.verifyTotp.mockImplementation(async () => {
    api.twoFactorEnabled = true;
    return { data: {}, error: null };
  });
  api.disable.mockImplementation(async () => {
    api.twoFactorEnabled = false;
    return { data: { status: true }, error: null };
  });
  api.generateBackupCodes.mockResolvedValue({
    data: { status: true, backupCodes: ["CCCCC-DDDDD"] },
    error: null,
  });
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
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
});
afterEach(async () => {
  await leaveSettings();
  container.remove();
  vi.unstubAllGlobals();
});

/** Lets requests, and what React Query does after them, finish. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

async function openSettings() {
  const i18n = await testI18n("es");
  root = createRoot(container);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <Settings />
        </QueryClientProvider>
      </I18nextProvider>,
    ),
  );
  await settle();
}

const leaveSettings = () => act(async () => root.unmount());

function find<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Nothing on the page matches ${selector}`);
  }
  return element;
}

function button(name: string): HTMLButtonElement {
  const match = [...document.querySelectorAll("button")].find((el) =>
    el.textContent?.includes(name),
  );
  if (!match) {
    throw new Error(`No "${name}" button on the page`);
  }
  return match;
}

async function click(element: HTMLElement) {
  await act(async () => element.click());
  await settle();
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function pressEnter(input: HTMLInputElement) {
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await settle();
}

const twoFactorSwitch = () => find("#two-factor-switch");
const isOn = () => twoFactorSwitch().getAttribute("aria-checked");
const dialog = () => document.querySelector('[role="dialog"]');
const passwordInput = () => find<HTMLInputElement>("#password-confirm");
const dialogCodeInput = () => find<HTMLInputElement>("#totp-code-confirm");
const setupCodeInput = () => find<HTMLInputElement>("input[data-input-otp]");

async function submitPassword(password: string) {
  await type(passwordInput(), password);
  await click(button("Confirmar"));
}

async function startSetup() {
  await click(twoFactorSwitch());
  await submitPassword("right");
}

describe("the backup codes step of the two-factor setup", () => {
  it("does nothing on Enter until the backup codes are confirmed as saved", async () => {
    await openSettings();
    await startSetup();
    await type(setupCodeInput(), "123456");

    await pressEnter(setupCodeInput());
    expect(api.verifyTotp).not.toHaveBeenCalled();
    expect(api.toast.error).not.toHaveBeenCalled();

    await click(find("#backup-codes-saved"));
    await pressEnter(setupCodeInput());
    expect(api.verifyTotp).toHaveBeenCalledExactlyOnceWith({ code: "123456" });
  });

  it("asks again when the setup restarts, because the codes are new", async () => {
    await openSettings();
    await startSetup();
    await click(find("#backup-codes-saved"));
    await startSetup();

    expect(find("#backup-codes-saved").getAttribute("aria-checked")).toBe("false");
    await type(setupCodeInput(), "123456");
    await pressEnter(setupCodeInput());
    expect(api.verifyTotp).not.toHaveBeenCalled();
  });
});

describe("a failure that is not a wrong password or code", () => {
  it("says the session expired, in the person's language", async () => {
    api.enable.mockResolvedValueOnce({
      data: null,
      error: { status: 401, code: "UNAUTHORIZED", message: "Unauthorized" },
    });
    await openSettings();
    await startSetup();

    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(
      "Sesión expirada. Por favor, iniciá sesión de nuevo.",
    );
  });

  it("explains a rate limit while verifying the setup code", async () => {
    api.verifyTotp.mockResolvedValueOnce(RATE_LIMITED);
    const i18n = await testI18n("es");
    await openSettings();
    await startSetup();
    await click(find("#backup-codes-saved"));
    await type(setupCodeInput(), "123456");
    await pressEnter(setupCodeInput());

    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(
      i18n.t("notifications.auth.errors.tooManyRequests"),
    );
  });
});

describe("a wrong password or code", () => {
  it("keeps the dialog open to try again when enabling", async () => {
    api.enable.mockResolvedValueOnce(WRONG_PASSWORD);
    await openSettings();
    await click(twoFactorSwitch());
    await submitPassword("wrong");

    expect(dialog()).not.toBeNull();
    expect(passwordInput().value).toBe("");
    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(WRONG_PASSWORD_ES);

    await submitPassword("right");
    expect(dialog()).toBeNull();
    expect(api.enable.mock.calls).toEqual([[{ password: "wrong" }], [{ password: "right" }]]);
  });

  it("keeps the dialog open to try again when regenerating the backup codes", async () => {
    api.twoFactorEnabled = true;
    api.generateBackupCodes.mockResolvedValueOnce(WRONG_PASSWORD);
    await openSettings();
    await click(button("Regenerar"));
    await submitPassword("wrong");

    expect(passwordInput().value).toBe("");
    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(WRONG_PASSWORD_ES);

    await submitPassword("right");
    expect(dialog()?.textContent).toContain("CCCCC-DDDDD");
  });

  it("keeps the dialog open and the code typed when the password is wrong on disabling", async () => {
    api.twoFactorEnabled = true;
    api.disable.mockResolvedValueOnce(WRONG_PASSWORD);
    await openSettings();
    await click(twoFactorSwitch());
    await type(dialogCodeInput(), "123456");
    await submitPassword("wrong");

    expect(passwordInput().value).toBe("");
    expect(dialogCodeInput().value).toBe("123456");
    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(WRONG_PASSWORD_ES);
    expect(isOn()).toBe("true");
  });

  it("clears only the code when the code is wrong on disabling, and does not disable", async () => {
    api.twoFactorEnabled = true;
    api.verifyTotp.mockResolvedValueOnce(WRONG_CODE);
    await openSettings();
    await click(twoFactorSwitch());
    await type(dialogCodeInput(), "000000");
    await submitPassword("right");

    expect(dialogCodeInput().value).toBe("");
    expect(passwordInput().value).toBe("right");
    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(
      "Código TOTP inválido. Por favor, intentá de nuevo.",
    );
    expect(api.disable).not.toHaveBeenCalled();

    await type(dialogCodeInput(), "123456");
    await click(button("Confirmar"));
    expect(api.disable).toHaveBeenCalledExactlyOnceWith({ password: "right" });
    expect(api.verifyTotp.mock.invocationCallOrder[1]).toBeLessThan(
      api.disable.mock.invocationCallOrder[0],
    );
    expect(dialog()).toBeNull();
  });

  it.each([
    [
      "a rate limit",
      async () => RATE_LIMITED,
      "Hiciste demasiados intentos. Esperá un momento y probá de nuevo.",
    ],
    [
      "a network failure",
      async () => {
        throw new TypeError("Failed to fetch");
      },
      "Error al habilitar 2FA: Failed to fetch",
    ],
  ])("does not report %s as a wrong password", async (_name, answer, message) => {
    api.enable.mockImplementationOnce(answer);
    await openSettings();
    await click(twoFactorSwitch());
    await submitPassword("right");

    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(message);
    expect(dialog()).toBeNull();
  });
});

describe("the two-factor switch after leaving Settings and returning", () => {
  it("is off after turning two-factor off", async () => {
    api.twoFactorEnabled = true;
    await openSettings();
    await click(twoFactorSwitch());
    await type(dialogCodeInput(), "123456");
    await submitPassword("right");
    expect(isOn()).toBe("false");

    await leaveSettings();
    await openSettings();
    expect(isOn()).toBe("false");
  });

  it("is on after turning two-factor on", async () => {
    await openSettings();
    await startSetup();
    await click(find("#backup-codes-saved"));
    await type(setupCodeInput(), "123456");
    await pressEnter(setupCodeInput());
    expect(isOn()).toBe("true");

    await leaveSettings();
    await openSettings();
    expect(isOn()).toBe("true");
  });

  it("is right at once when the person leaves before the new session arrives", async () => {
    api.twoFactorEnabled = true;
    await openSettings();
    api.getSession.mockImplementation(() => new Promise(() => {}));
    await click(twoFactorSwitch());
    await type(dialogCodeInput(), "123456");
    await submitPassword("right");

    await leaveSettings();
    await openSettings();
    expect(isOn()).toBe("false");
  });

  it("keeps a name being edited when two-factor changes", async () => {
    api.twoFactorEnabled = true;
    await openSettings();
    const name = find<HTMLInputElement>('input[value="Ada"]');
    await type(name, "Ada Lovelace");
    await click(twoFactorSwitch());
    await type(dialogCodeInput(), "123456");
    await submitPassword("right");

    expect(isOn()).toBe("false");
    expect(name.value).toBe("Ada Lovelace");
  });
});
