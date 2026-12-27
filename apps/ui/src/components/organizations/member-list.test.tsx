// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizationMember } from "@/lib/organization-types";
import { testI18n } from "@/test/translator";
import { MemberList } from "./member-list";

const mocks = vi.hoisted(() => ({ members: [] as unknown[] }));
vi.mock("@/env", () => ({
  env: { VITE_DEFAULT_CURRENCY: "USD", VITE_DEFAULT_LOCALE: "en-US" },
}));
vi.mock("@/hooks/use-organizations", () => ({
  useOrganizationMembers: () => ({ data: mocks.members, isLoading: false }),
  useRemoveMember: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateMemberRole: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

/** One entry of `GET /organization/list-members`: the email is only inside `user`. */
function apiMember(id: string, name: string, email: string): OrganizationMember {
  return {
    id: `member_${id}`,
    organizationId: "org_1",
    userId: `user_${id}`,
    role: "member",
    createdAt: new Date("2026-11-01T12:00:00.000Z"),
    user: { id: `user_${id}`, name, email, image: null },
  };
}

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

async function renderMembers(...members: unknown[]) {
  mocks.members = members;
  const i18n = await testI18n("en");
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <MemberList currentUserId="user_me" currentUserRole="owner" organizationId="org_1" />
      </I18nextProvider>,
    ),
  );
}

const initials = () => container.querySelector('[data-slot="avatar-fallback"]')?.textContent;

const press = (element: Element | null | undefined) =>
  act(async () => {
    element?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    element?.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
  });

describe("MemberList", () => {
  it("shows the email's initial for a member with an empty name", async () => {
    await renderMembers(apiMember("1", "", "grace@example.com"));

    expect(initials()).toBe("G");
    expect(container.textContent).toContain("grace@example.com");
  });

  it("shows the email's initial for a member with no name at all", async () => {
    const member = apiMember("1", "", "grace@example.com");
    await renderMembers({ ...member, user: { ...member.user, name: null } });

    expect(initials()).toBe("G");
    expect(container.textContent).toContain("grace@example.com");
  });

  it("treats a name with only spaces as no name", async () => {
    await renderMembers(apiMember("1", "  ", "grace@example.com"));

    expect(initials()).toBe("G");
    expect(container.querySelector("tbody .font-medium")?.textContent?.trim()).not.toBe("");
  });

  it("shows the name, its initials and the email of every member", async () => {
    await renderMembers(
      apiMember("1", "Ada Lovelace", "ada@example.com"),
      apiMember("2", "Alan Turing", "alan@example.com"),
    );

    expect(initials()).toBe("AL");
    for (const text of ["Ada Lovelace", "ada@example.com", "Alan Turing", "alan@example.com"]) {
      expect(container.textContent).toContain(text);
    }
  });

  it("names a member without a name by email when asking to remove them", async () => {
    await renderMembers(apiMember("1", "", "grace@example.com"));

    await press(container.querySelector('[data-slot="dropdown-menu-trigger"]'));
    const items = [...document.querySelectorAll('[role="menuitem"]')];
    await press(items.at(-1));

    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "grace@example.com",
    );
  });
});
