// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testI18n } from "@/test/translator";
import AcceptInvitation from "./accept-invitation";

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "user_1" } }, isPending: false }),
    organization: { acceptInvitation: async () => ({ data: null, error: { status: 403 } }) },
  },
}));
vi.mock("@/hooks/use-invitation-preview", () => ({
  useInvitationPreview: () => ({
    data: {
      id: "inv_1",
      role: "admin",
      status: "pending",
      expiresAt: "2999-01-01T00:00:00.000Z",
      organization: { name: "Acme", logo: null },
    },
    isLoading: false,
    error: null,
  }),
}));
vi.mock("@/lib/format", () => ({ formatDate: () => "Nov 1, 2026" }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));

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

it("explains a refused answer under the same single heading", async () => {
  const i18n = await testI18n("es");
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={["/accept-invitation/inv_1"]}>
          <Routes>
            <Route element={<AcceptInvitation />} path="/accept-invitation/:id" />
          </Routes>
        </MemoryRouter>
      </I18nextProvider>,
    ),
  );
  const accept = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Aceptar invitación",
  );

  await act(async () => accept?.click());

  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "No pudimos actualizar esta invitación.",
  );
  expect(container.querySelectorAll("h1")).toHaveLength(1);
});
