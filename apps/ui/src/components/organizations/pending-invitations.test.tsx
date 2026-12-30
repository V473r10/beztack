// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testI18n } from "@/test/translator";
import { PendingInvitations } from "./pending-invitations";

const mocks = vi.hoisted(() => ({
  invitations: [] as unknown[],
  cancel: vi.fn(),
  isMobile: false,
}));
vi.mock("@/env", () => ({
  env: { VITE_DEFAULT_CURRENCY: "USD", VITE_DEFAULT_LOCALE: "en-US" },
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => mocks.isMobile }));
vi.mock("@/hooks/use-organizations", () => ({
  useOrganizationInvitations: () => ({ data: mocks.invitations, isLoading: false }),
  useCancelInvitation: () => ({ mutateAsync: mocks.cancel, isPending: false }),
}));

const DAY = 86_400_000;

function invitation(id: string, expiresInDays: number) {
  return {
    id: `invitation_${id}`,
    email: `${id}@example.com`,
    role: "admin",
    status: "pending",
    createdAt: new Date(Date.now() - DAY),
    expiresAt: new Date(Date.now() + expiresInDays * DAY),
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isMobile = false;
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

type Props = { canCancelInvitations?: boolean; onInviteMembers?: () => void };

async function renderInvitations(invitations: unknown[], props: Props = {}) {
  mocks.invitations = invitations;
  const i18n = await testI18n("en");
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <PendingInvitations canCancelInvitations organizationId="org_1" {...props} />
      </I18nextProvider>,
    ),
  );
}

const press = (element: Element | null | undefined) =>
  act(async () => {
    element?.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
  });

const cancelButton = (email: string) =>
  container.querySelector(`[aria-label="Cancel invitation for ${email}"]`);

const inviteButton = () =>
  [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Invite Members",
  );

describe("PendingInvitations", () => {
  it("cancels by invitation id, after confirming", async () => {
    await renderInvitations([invitation("ada", 3)]);

    await press(cancelButton("ada@example.com"));
    expect(mocks.cancel).not.toHaveBeenCalled();
    await press([...document.querySelectorAll('[role="alertdialog"] button')].at(-1));

    expect(mocks.cancel).toHaveBeenCalledWith({ invitationId: "invitation_ada" });
  });

  it("offers no cancel for an expired invitation", async () => {
    await renderInvitations([invitation("ada", -1), invitation("alan", 3)]);

    expect(container.textContent).toContain("Expired");
    expect(cancelButton("ada@example.com")).toBeNull();
    expect(cancelButton("alan@example.com")).not.toBeNull();
  });

  it.each([true, false])("says when an invitation expired (phone: %s)", async (isMobile) => {
    mocks.isMobile = isMobile;
    await renderInvitations([invitation("ada", -1)]);
    expect(container.textContent).toMatch(/Expired \w{3} \d/);
    expect(container.textContent).not.toMatch(/Expires \w{3} \d/);

    await renderInvitations([invitation("ada", 3)]);
    expect(container.textContent).toMatch(/Expires \w{3} \d/);
  });

  it("offers no cancel without permission", async () => {
    await renderInvitations([invitation("ada", 3)], { canCancelInvitations: false });

    expect(container.textContent).toContain("ada@example.com");
    expect(cancelButton("ada@example.com")).toBeNull();
  });

  it("shows role, status and cancel in rows, without a table, on a phone", async () => {
    mocks.isMobile = true;
    await renderInvitations([invitation("ada", 3)]);

    expect(container.querySelector("table")).toBeNull();
    const row = container.querySelector("li");
    for (const text of ["ada@example.com", "Admin", "Pending", "Sent", "Expires"]) {
      expect(row?.textContent).toContain(text);
    }
    expect(row?.contains(cancelButton("ada@example.com"))).toBe(true);
  });

  it("offers to invite from the empty state only to those given the action", async () => {
    await renderInvitations([]);
    expect(container.textContent).toContain("No pending invitations");
    expect(inviteButton()).toBeUndefined();

    const onInviteMembers = vi.fn();
    await renderInvitations([], { onInviteMembers });
    await press(inviteButton());

    expect(onInviteMembers).toHaveBeenCalledOnce();
  });
});
