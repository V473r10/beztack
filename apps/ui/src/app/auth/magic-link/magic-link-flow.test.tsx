// @vitest-environment jsdom
import i18next from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import es from "@/lib/i18n/locales/es.json";
import { MagicLinkEntry } from "./components/entry";
import MagicLink from "./magic-link";

const mocks = vi.hoisted(() => ({
  magicLink: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock("@/env", () => ({ env: { VITE_APP_NAME: "Beztack" } }));
vi.mock("@/lib/auth-client", () => ({
  authClient: { signIn: { magicLink: mocks.magicLink } },
}));
vi.mock("sonner", () => ({ toast: mocks.toast }));

const SENT = { data: { status: true }, error: null };
const TOO_MANY = {
  data: null,
  error: {
    status: 429,
    statusText: "Too Many Requests",
    code: "TOO_MANY_MAGIC_LINK_REQUESTS",
    message: "Too many magic links requested for this email. Try again later.",
  },
};

let container: HTMLDivElement;
let root: Root;
const i18n = i18next.createInstance();

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18n.init({
    lng: "es",
    resources: { es: { translation: es } },
    interpolation: { escapeValue: false },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function render(screen: React.ReactNode, url: string) {
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={[url]}>{screen}</MemoryRouter>
      </I18nextProvider>,
    ),
  );
}

async function requestLinkFor(email: string) {
  const input = container.querySelector<HTMLInputElement>('input[type="email"]');
  const form = container.querySelector("form");
  if (!(input && form)) {
    throw new Error("The magic link form is not on the page");
  }
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, email);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
}

function button(text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((b) => b.textContent === text);
  if (!found) {
    throw new Error(`No "${text}" button on the page`);
  }
  return found;
}

describe("requesting a magic link", () => {
  it("sends the link from this page's origin and confirms where it went", async () => {
    mocks.magicLink.mockResolvedValue(SENT);
    await render(<MagicLink />, "/auth/magic-link?next=%2Fbilling");

    await requestLinkFor("ada@example.com");

    const origin = window.location.origin;
    expect(mocks.magicLink).toHaveBeenCalledWith({
      email: "ada@example.com",
      callbackURL: `${origin}/billing`,
      newUserCallbackURL: `${origin}/billing`,
      errorCallbackURL: `${origin}/auth/magic-link?next=%2Fbilling`,
    });
    const heading = container.querySelector("h1");
    expect(heading?.textContent).toBe("Revisá tu email");
    expect(container.textContent).toContain(
      "Te mandamos un link a ada@example.com. Vence en 15 minutos.",
    );
    expect(container.querySelector('input[type="email"]')).toBeNull();
  });

  // The submit button that had focus is gone: focus moves to the new heading,
  // and the tab title says the page changed.
  it("moves focus to the confirmation and retitles the page", async () => {
    mocks.magicLink.mockResolvedValue(SENT);
    await render(<MagicLink />, "/auth/magic-link");

    await requestLinkFor("ada@example.com");

    expect(document.activeElement).toBe(container.querySelector("h1"));
    expect(document.title).toBe("Revisá tu email - Beztack");
  });

  it("explains the per-email limit when another link is asked too soon", async () => {
    mocks.magicLink.mockResolvedValueOnce(SENT).mockResolvedValueOnce(TOO_MANY);
    await render(<MagicLink />, "/auth/magic-link");
    await requestLinkFor("ada@example.com");

    await act(async () => button("Mandame otro link").click());

    expect(mocks.magicLink).toHaveBeenLastCalledWith(
      expect.objectContaining({ email: "ada@example.com" }),
    );
    expect(container.textContent).toContain(
      "Pediste demasiados links para este email. Esperá 15 minutos y probá de nuevo.",
    );
    expect(mocks.toast.success).not.toHaveBeenCalled();
  });

  it("keeps the email when the API refuses it, so it can be fixed and sent again", async () => {
    mocks.magicLink.mockResolvedValue(TOO_MANY);
    await render(<MagicLink />, "/auth/magic-link");

    await requestLinkFor("ada@example.com");

    expect(container.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe(
      "ada@example.com",
    );
    expect(container.textContent).toContain("Pediste demasiados links para este email.");
  });
});

describe("MagicLinkEntry", () => {
  it.each([
    ["sign-in", "Entrar con un link por email"],
    ["sign-up", "Registrate con un link por email"],
  ] as const)("on %s, leads to the magic link page keeping ?next=", async (page, label) => {
    await render(<MagicLinkEntry page={page} />, "/auth/sign-in?next=%2Fbilling");

    const link = container.querySelector("a");
    expect(link?.textContent).toBe(label);
    expect(link?.getAttribute("href")).toBe("/auth/magic-link?next=%2Fbilling");
  });
});
