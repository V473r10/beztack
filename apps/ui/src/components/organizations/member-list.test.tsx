// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizationMember } from "@/lib/organization-types";
import { testI18n } from "@/test/translator";
import { MemberList } from "./member-list";

const mocks = vi.hoisted(() => ({
  members: [] as unknown[],
  removeMember: vi.fn(),
  updateRole: vi.fn(),
  isMobile: false,
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => mocks.isMobile }));
vi.mock("@/env", () => ({
  env: { VITE_DEFAULT_CURRENCY: "USD", VITE_DEFAULT_LOCALE: "en-US" },
}));
vi.mock("@/hooks/use-organizations", () => ({
  useOrganizationMembers: () => ({ data: mocks.members, isLoading: false }),
  useRemoveMember: () => ({ mutateAsync: mocks.removeMember, isPending: false }),
  useUpdateMemberRole: () => ({ mutateAsync: mocks.updateRole, isPending: false }),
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

async function renderMembers(...members: unknown[]) {
  await renderMembersAs("owner", ...members);
}

async function renderMembersAs(currentUserRole: string, ...members: unknown[]) {
  mocks.members = members;
  const i18n = await testI18n("en");
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <MemberList
          currentUserId="user_me"
          currentUserRole={currentUserRole}
          organizationId="org_1"
        />
      </I18nextProvider>,
    ),
  );
}

const initials = () => container.querySelector('[data-slot="avatar-fallback"]')?.textContent;

const triggers = () => [...container.querySelectorAll('[data-slot="dropdown-menu-trigger"]')];

const press = (element: Element | null | undefined) =>
  act(async () => {
    element?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    element?.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
  });

async function openMenu(): Promise<Element[]> {
  await press(container.querySelector('[data-slot="dropdown-menu-trigger"]'));
  return [...document.querySelectorAll('[role="menuitem"]')];
}

const menuItems = async () => (await openMenu()).map((item) => item.textContent);

/** Presses the dialog's action, which comes after Cancel. */
const confirm = () => press([...document.querySelectorAll('[role="alertdialog"] button')].at(-1));

async function chooseMenuItem(name: string) {
  await press((await openMenu()).find((item) => item.textContent === name));
}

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

  it("removes and updates a member by member id, never by user id", async () => {
    await renderMembers(apiMember("1", "Ada", "ada@example.com"));

    await chooseMenuItem("Remove Member");
    await confirm();
    expect(mocks.removeMember).toHaveBeenCalledWith({
      organizationId: "org_1",
      memberId: "member_1",
    });

    await chooseMenuItem("Make Admin");
    await confirm();
    expect(mocks.updateRole).toHaveBeenCalledWith({
      organizationId: "org_1",
      memberId: "member_1",
      data: { role: "admin" },
    });
  });

  // better-auth refuses an admin who sets the owner role.
  it("offers the owner role to owners only", async () => {
    await renderMembersAs("owner", apiMember("1", "Ada", "ada@example.com"));
    expect(await menuItems()).toContain("Make Owner");
    await act(async () => root.unmount());

    root = createRoot(container);
    await renderMembersAs("admin", apiMember("1", "Ada", "ada@example.com"));
    const offered = await menuItems();
    expect(offered).toContain("Make Admin");
    expect(offered).not.toContain("Make Owner");
  });

  it("gives an admin no actions on an owner, nor anyone on themselves", async () => {
    await renderMembersAs(
      "admin",
      { ...apiMember("1", "Ada", "ada@example.com"), role: "owner" },
      { ...apiMember("me", "Me", "me@example.com"), role: "admin" },
    );

    expect(container.querySelector('[data-slot="dropdown-menu-trigger"]')).toBeNull();
  });

  it("offers no role editor beyond the Make items", async () => {
    await renderMembers(apiMember("1", "Ada", "ada@example.com"));

    expect(await menuItems()).toEqual(["Make Admin", "Make Owner", "Remove Member"]);
    expect(document.querySelectorAll('[role="menu"] [role="separator"]')).toHaveLength(1);
  });

  it("names the menu button after the member, or their email", async () => {
    await renderMembers(
      apiMember("1", " Ada ", "ada@example.com"),
      apiMember("2", "  ", "grace@example.com"),
    );

    expect(triggers().map((button) => button.getAttribute("aria-label"))).toEqual([
      "Actions for Ada",
      "Actions for grace@example.com",
    ]);
  });

  it("shows role and menu in rows, without a table, on a phone", async () => {
    mocks.isMobile = true;
    await renderMembers(apiMember("1", "Ada", "ada@example.com"));

    expect(container.querySelector("table")).toBeNull();
    const row = container.querySelector("li");
    expect(row?.textContent).toContain("Member");
    expect(row?.textContent).toContain("ada@example.com");
    expect(row?.querySelector('[aria-label="Actions for Ada"]')).not.toBeNull();
  });

  it("shows a table from tablet width up", async () => {
    await renderMembers(apiMember("1", "Ada", "ada@example.com"));

    expect(container.querySelector("table")).not.toBeNull();
    expect(container.querySelector("li")).toBeNull();
  });
});
