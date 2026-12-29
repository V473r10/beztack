// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/contexts/theme-context";
import { testI18n } from "@/test/translator";
import { ThemeSelector } from "./theme-selector";

const STORAGE_KEY = "ui-color-theme";
const THEME_CSS = ":root { --background: #fff; --primary: #123456; }";

let container: HTMLDivElement;
let root: Root;
const fetchTheme = vi.fn();

beforeEach(async () => {
  localStorage.clear();
  fetchTheme.mockReset().mockImplementation(async () => new Response(THEME_CSS));
  vi.stubGlobal("fetch", fetchTheme);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function renderSelector() {
  const i18n = await testI18n("es");
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient()}>
          <ThemeProvider>
            <ThemeSelector />
          </ThemeProvider>
        </QueryClientProvider>
      </I18nextProvider>,
    ),
  );
}

async function press(text: string) {
  await act(async () => {
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent?.includes(text))
      ?.click();
  });
}

const radios = () => [...document.querySelectorAll<HTMLButtonElement>("[role=radio]")];
const checked = () => radios().filter((radio) => radio.ariaChecked === "true");

describe("ThemeSelector", () => {
  it("shows the stored theme in the row and checks it in the dialog", async () => {
    localStorage.setItem(STORAGE_KEY, "vercel");
    await renderSelector();
    expect(container.textContent).toContain("Vercel");

    await press("Cambiar tema");
    await vi.waitFor(() => expect(radios()).toHaveLength(41));
    expect(checked().map((radio) => radio.value)).toEqual(["vercel"]);
    expect(document.activeElement).toBe(checked()[0]);
  });

  it("downloads nothing before the dialog opens", async () => {
    await renderSelector();
    expect(container.textContent).toContain("Default");
    expect(fetchTheme).not.toHaveBeenCalled();

    await press("Cambiar tema");
    expect(fetchTheme).toHaveBeenCalled();
  });

  it("applies and stores the choice at once, with the dialog still open", async () => {
    await renderSelector();
    await press("Cambiar tema");
    await vi.waitFor(() => expect(radios()).toHaveLength(41));

    await act(async () =>
      radios()
        .find((radio) => radio.value === "claude")
        ?.click(),
    );
    expect(localStorage.getItem(STORAGE_KEY)).toBe("claude");
    expect(document.documentElement.classList.contains("theme-claude")).toBe(true);
    expect(checked().map((radio) => radio.value)).toEqual(["claude"]);
    expect(container.textContent).toContain("Claude");
  });

  it("offers a retry when a theme does not load, and keeps the current one", async () => {
    fetchTheme.mockImplementation(async () => new Response("", { status: 500 }));
    await renderSelector();
    await press("Cambiar tema");
    await vi.waitFor(() =>
      expect(document.querySelector("[role=alert]")?.textContent).toContain(
        "No se pudieron cargar los temas.",
      ),
    );
    expect(document.documentElement.classList.contains("theme-default")).toBe(true);

    fetchTheme.mockImplementation(async () => new Response(THEME_CSS));
    await press("Reintentar");
    await vi.waitFor(() => expect(radios()).toHaveLength(41));
  });
});
