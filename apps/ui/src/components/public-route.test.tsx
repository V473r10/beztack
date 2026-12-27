// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: { data: null as unknown, isPending: false },
}));

vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => mocks.session } }));

import { PublicRoute } from "./public-route";

const SIGNED_IN = { data: { user: { id: "user_1" } }, isPending: false };

function Location() {
  const { pathname, search } = useLocation();
  return <p>{`at ${pathname}${search}`}</p>;
}

let root: Root;
let container: HTMLElement;

function open(path: string): string {
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<PublicRoute>{"sign-in form"}</PublicRoute>} path="/auth/sign-in" />
          <Route element={<Location />} path="*" />
        </Routes>
      </MemoryRouter>,
    ),
  );
  return container.textContent ?? "";
}

describe("PublicRoute", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it("shows the auth page to a visitor", () => {
    mocks.session = { data: null, isPending: false };
    expect(open("/auth/sign-in?next=%2Fbilling")).toBe("sign-in form");
  });

  it("sends someone signed in to next, with its query string", () => {
    mocks.session = SIGNED_IN;
    const next = "/checkout-confirm?tier=pro&billingPeriod=yearly";
    expect(open(`/auth/sign-in?next=${encodeURIComponent(next)}`)).toBe(`at ${next}`);
  });

  it.each(["", "https://evil.example", "//evil.example", "/\\evil.example", "/auth/sign-in"])(
    "sends someone signed in home when next is '%s'",
    (next) => {
      mocks.session = SIGNED_IN;
      expect(open(`/auth/sign-in?next=${encodeURIComponent(next)}`)).toBe("at /");
    },
  );
});
