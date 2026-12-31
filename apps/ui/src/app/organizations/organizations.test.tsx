// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testI18n } from "@/test/translator";
import OrganizationsPage from "./organizations";

const mocks = vi.hoisted(() => ({
  organizations: [] as unknown[],
  active: null as unknown,
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "user_me" } } }) },
}));
vi.mock("@/hooks/use-organizations", () => ({
  useOrganizations: () => ({ data: mocks.organizations }),
  useActiveOrganization: () => ({ data: mocks.active }),
  useOrganizationMembers: () => ({ data: [] }),
}));
// The sections of the page have their own tests.
vi.mock("@/components/organizations", () => ({
  CreateOrganizationDialog: () => null,
  InviteMemberDialog: () => null,
  MemberList: () => null,
  OrganizationList: () => null,
  OrganizationSettings: () => null,
  PendingInvitations: () => null,
}));

const organization = (id: string) => ({ id, name: `Org ${id}`, slug: id, logo: null });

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

async function renderPage(...organizations: ReturnType<typeof organization>[]) {
  mocks.organizations = organizations;
  mocks.active = organizations[0] ?? null;
  const i18n = await testI18n("en");
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <OrganizationsPage />
        </MemoryRouter>
      </I18nextProvider>,
    ),
  );
}

describe("OrganizationsPage", () => {
  it("lists all organizations only when there is more than one", async () => {
    await renderPage(organization("a"));
    expect(container.textContent).toContain("Org a");
    expect(container.textContent).not.toContain("All Organizations");

    await renderPage(organization("a"), organization("b"));
    expect(container.textContent).toContain("All Organizations");
  });

  it("has one h1, followed by h2", async () => {
    await renderPage(organization("a"));

    const levels = [...container.querySelectorAll("h1, h2, h3, h4")].map((h) => h.tagName);
    expect(levels).toEqual(["H1", "H2"]);
  });

  it("invites a user without organizations to create the first one", async () => {
    await renderPage();

    expect(container.querySelector("h2")?.textContent).toBe("Get Started with Organizations");
    expect(container.textContent).toContain("Create Your First Organization");
    expect(container.querySelector('[role="tablist"]')).toBeNull();
  });
});
