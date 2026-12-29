// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testI18n } from "@/test/translator";
import { UserInvitations } from "./user-invitations";

const query = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/env", () => ({
  env: { VITE_DEFAULT_CURRENCY: "USD", VITE_DEFAULT_LOCALE: "en-US" },
}));
vi.mock("@/lib/auth-client", () => ({ authClient: {} }));
vi.mock("@/hooks/use-organizations", () => ({
  useUserInvitations: () => query.current,
  useAcceptInvitation: () => ({ isPending: false, mutate: () => {} }),
  useRejectInvitation: () => ({ isPending: false, mutate: () => {} }),
}));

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

async function renderWith(result: Record<string, unknown>) {
  query.current = { data: undefined, isPending: false, refetch: () => {}, ...result };
  const i18n = await testI18n("es");
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient()}>
          <UserInvitations />
        </QueryClientProvider>
      </I18nextProvider>,
    ),
  );
}

const buttons = () => [...container.querySelectorAll("button")];

describe("UserInvitations", () => {
  it("says there are none in one line, with nothing to press", async () => {
    await renderWith({ data: [] });
    expect(container.querySelectorAll("p")).toHaveLength(1);
    expect(container.querySelector("svg")).toBeNull();
    expect(buttons()).toHaveLength(0);
  });

  it("does not take a failed request for no invitations, and offers a retry", async () => {
    const refetch = vi.fn();
    await renderWith({ refetch });
    expect(container.querySelector("[role=alert]")?.textContent).toContain(
      "No se pudieron cargar tus invitaciones.",
    );
    await act(async () => buttons()[0].click());
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("lists an invitation with its organization, role and both answers", async () => {
    await renderWith({
      data: [
        {
          id: "invitation_1",
          role: "admin",
          status: "pending",
          expiresAt: "2099-12-01T00:00:00.000Z",
          organization: { name: "Cooperativa Ñandú" },
        },
      ],
    });
    const row = container.querySelector("li")?.textContent;
    expect(row).toContain("Cooperativa Ñandú");
    expect(row).toContain("Admin");
    expect(buttons().map((button) => button.textContent)).toEqual(["Rechazar", "Aceptar"]);
  });
});
