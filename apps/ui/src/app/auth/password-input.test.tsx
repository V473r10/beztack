// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testI18n } from "@/test/translator";
import { SignInForm } from "./sign-in/components/form";
import { SignUpForm } from "./sign-up/components/form";

vi.mock("@/env", () => ({ env: { VITE_DEMO_MODE: false } }));
vi.mock("./auth-submissions", () => ({ submitSignIn: vi.fn(), submitSignUp: vi.fn() }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe.each([
  ["sign-in", SignInForm, 1],
  ["sign-up", SignUpForm, 2],
] as const)("show/hide password on %s", (_name, Form, fields) => {
  it("is in the tab order of every password field and says what it does", async () => {
    const i18n = await testI18n("en");
    await act(async () =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter>
              <Form />
            </MemoryRouter>
          </QueryClientProvider>
        </I18nextProvider>,
      ),
    );
    const toggles = () => [...container.querySelectorAll<HTMLButtonElement>("button[aria-label]")];

    expect(container.querySelectorAll('input[type="password"]')).toHaveLength(fields);
    expect(toggles().map((toggle) => [toggle.ariaLabel, toggle.tabIndex])).toEqual(
      Array.from({ length: fields }, () => ["Show password", 0]),
    );

    await act(async () => toggles()[0]?.click());

    expect(container.querySelectorAll('input[type="password"]')).toHaveLength(0);
    expect(toggles()[0]?.ariaLabel).toBe("Hide password");
  });
});
