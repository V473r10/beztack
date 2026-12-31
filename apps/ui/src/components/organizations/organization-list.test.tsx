// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testI18n } from "@/test/translator";
import { OrganizationList } from "./organization-list";

const organization = (id: string) => ({ id, name: `Org ${id}`, slug: id, logo: null });

const mocks = vi.hoisted(() => ({ setActive: vi.fn(), refetch: vi.fn(), onManage: vi.fn() }));
vi.mock("@/hooks/use-organizations", () => ({
  useOrganizations: () => ({ data: [organization("a"), organization("b")], isLoading: false }),
  useActiveOrganization: () => ({ data: organization("a"), refetch: mocks.refetch }),
  useSetActiveOrganization: () => ({ mutateAsync: mocks.setActive, isPending: false }),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const i18n = await testI18n("en");
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <OrganizationList onManageOrganization={mocks.onManage} />
      </I18nextProvider>,
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const pressGear = (name: string) =>
  act(async () => {
    container.querySelector<HTMLButtonElement>(`button[aria-label$="${name}"]`)?.click();
  });

describe("the gear of an organization", () => {
  it("opens the active one without switching", async () => {
    await pressGear("Org a");

    expect(mocks.setActive).not.toHaveBeenCalled();
    expect(mocks.onManage).toHaveBeenCalledWith(organization("a"));
  });

  it("switches to another one before opening it", async () => {
    mocks.refetch.mockImplementation(async () => {
      expect(mocks.onManage).not.toHaveBeenCalled();
      return { data: organization("b") };
    });
    await pressGear("Org b");

    expect(mocks.setActive).toHaveBeenCalledWith("b");
    expect(mocks.onManage).toHaveBeenCalledWith(organization("b"));
  });

  it("opens nothing when the switch fails", async () => {
    mocks.setActive.mockRejectedValue(new Error("no"));
    await pressGear("Org b");

    expect(mocks.onManage).not.toHaveBeenCalled();
  });

  it("opens nothing while the page still has the previous one", async () => {
    mocks.refetch.mockResolvedValue({ data: organization("a") });
    await pressGear("Org b");

    expect(mocks.onManage).not.toHaveBeenCalled();
  });
});
